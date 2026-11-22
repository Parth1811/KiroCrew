"""Session-start context for single-session Slack channels (``slack.context_root``).

Claude Code started with ``--setting-sources=user`` loads no ``CLAUDE.md``, and
adding ``project`` would also run a repo's own hooks. So a channel session gets
its shared context from the gateway instead: on a cold start (and again after a
reset or a compaction) the dispatcher builds one block and sends it ahead of the
first prompt through ``build_message``'s ``request_prefix_context``.

The block holds, in order:

1. ``<root>/steering/*.md``, sorted by name.
2. ``<root>/slack_channels/<channel name>/context.md``.
3. The channel's ``context_files`` (relative to *root*, or absolute).
4. Each ``CLAUDE.md`` from the share root down to the channel folder.

The share root is the parent of *root*. A line that is only ``@path`` is replaced
by that file's text, but only when its real path is inside the share root (a
file outside it is named, never read). Imports nest at most
``MAX_IMPORT_DEPTH`` levels, and the whole body stops at ``MAX_BYTES`` with a
note naming what was left out.
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass, field

MAX_BYTES = 60 * 1024
MAX_IMPORT_DEPTH = 3

_IMPORT_LINE = re.compile(r"^\s*@(\S+)\s*$")


@dataclass
class ChannelContext:
    """One built block and what went into it."""

    text: str
    cwd: str
    #: ``(path, bytes)`` for every file whose text is in the block, imports included.
    files: list[tuple[str, int]] = field(default_factory=list)
    #: Paths named in the block but not read (outside the share root, too deep, cycles).
    refused: list[str] = field(default_factory=list)
    #: Paths left out because the size cap was reached.
    dropped: list[str] = field(default_factory=list)
    truncated: bool = False

    @property
    def body_bytes(self) -> int:
        return sum(n for _, n in self.files)


def _real(path: str) -> str:
    return os.path.realpath(os.path.expanduser(path))


def _inside(path: str, root: str) -> bool:
    return path == root or path.startswith(root.rstrip(os.sep) + os.sep)


def _read(path: str) -> str | None:
    try:
        with open(path, encoding="utf-8", errors="replace") as fh:
            return fh.read()
    except OSError:
        return None


class _Builder:
    def __init__(self, share_root: str, max_bytes: int) -> None:
        self.share_root = share_root
        self.max_bytes = max_bytes
        self.used = 0
        self.seen: set[str] = set()
        self.ctx = ChannelContext(text="", cwd="")
        self.sections: list[str] = []

    def _take(self, path: str, text: str) -> str | None:
        """Charge *text* to the cap; ``None`` once the cap is reached."""
        size = len(text.encode("utf-8"))
        if self.ctx.truncated or self.used + size > self.max_bytes:
            self.ctx.truncated = True
            self.ctx.dropped.append(path)
            return None
        self.used += size
        self.ctx.files.append((path, size))
        return text

    def expand(self, path: str, text: str, depth: int, stack: tuple[str, ...]) -> str:
        """*text* with its ``@path`` lines replaced by the imported file text."""
        out: list[str] = []
        base = os.path.dirname(path)
        for line in text.splitlines(keepends=True):
            m = _IMPORT_LINE.match(line)
            if not m:
                out.append(line)
                continue
            raw = m.group(1)
            target = _real(raw if os.path.isabs(os.path.expanduser(raw)) else os.path.join(base, raw))
            if not _inside(target, self.share_root):
                self.ctx.refused.append(target)
                out.append(f"[import not loaded: {raw} is outside {self.share_root}]\n")
                continue
            if depth >= MAX_IMPORT_DEPTH:
                self.ctx.refused.append(target)
                out.append(f"[import not loaded: {raw} is past the depth limit of {MAX_IMPORT_DEPTH}]\n")
                continue
            if target in stack:
                self.ctx.refused.append(target)
                out.append(f"[import not loaded: {raw} is an import cycle]\n")
                continue
            if target in self.seen:
                out.append(f"[import {raw}: already loaded above]\n")
                continue
            body = _read(target) if os.path.isfile(target) else None
            if body is None:
                out.append(f"[import not loaded: {raw} does not exist]\n")
                continue
            self.seen.add(target)
            body = self._take(target, body)
            if body is None:
                out.append(f"[import not loaded: {raw}, size limit reached]\n")
                continue
            expanded = self.expand(target, body, depth + 1, (*stack, target))
            out.append(f"[begin import {target}]\n{expanded.rstrip()}\n[end import {target}]\n")
        return "".join(out)

    def add_file(self, path: str) -> None:
        real = _real(path)
        if not _inside(real, self.share_root):
            self.ctx.refused.append(real)
            return
        if real in self.seen or not os.path.isfile(real):
            return
        body = _read(real)
        if body is None:
            return
        self.seen.add(real)
        body = self._take(real, body)
        if body is None:
            return
        expanded = self.expand(real, body, 0, (real,))
        self.sections.append(f"===== FILE {real} =====\n{expanded.rstrip()}\n")


def _claude_md_chain(share_root: str, cwd: str) -> list[str]:
    """``CLAUDE.md`` paths from *share_root* down to *cwd*, outermost first."""
    if not cwd or not _inside(cwd, share_root):
        return [os.path.join(share_root, "CLAUDE.md")]
    rel = os.path.relpath(cwd, share_root)
    dirs = [share_root]
    if rel != ".":
        cur = share_root
        for part in rel.split(os.sep):
            cur = os.path.join(cur, part)
            dirs.append(cur)
    return [os.path.join(d, "CLAUDE.md") for d in dirs]


def build_channel_context(
    *,
    root: str,
    channel_id: str,
    channel_name: str,
    cwd: str,
    context_files: tuple[str, ...] | list[str] = (),
    max_bytes: int = MAX_BYTES,
) -> ChannelContext | None:
    """Build the session-start block for one channel, or ``None`` when *root* is unset."""
    if not root:
        return None
    root_real = _real(root)
    if not os.path.isdir(root_real):
        return None
    share_root = os.path.dirname(root_real)
    cwd_real = _real(cwd) if cwd else ""
    b = _Builder(share_root, max_bytes)
    b.ctx.cwd = cwd_real

    steering = os.path.join(root_real, "steering")
    if os.path.isdir(steering):
        for name in sorted(os.listdir(steering)):
            if name.endswith(".md"):
                b.add_file(os.path.join(steering, name))
    if channel_name and "/" not in channel_name and channel_name not in (".", ".."):
        b.add_file(os.path.join(root_real, "slack_channels", channel_name, "context.md"))
    for extra in context_files:
        if isinstance(extra, str) and extra:
            b.add_file(extra if os.path.isabs(extra) else os.path.join(root_real, extra))
    for path in _claude_md_chain(share_root, cwd_real):
        b.add_file(path)

    label = f"#{channel_name} ({channel_id})" if channel_name else channel_id
    header = [
        "[CHANNEL CONTEXT]",
        f"Channel: {label}",
        f"Working folder: {cwd_real or '(default)'}",
        f"Shared root: {share_root}",
        "Files loaded, in order (imports included):",
    ]
    header += [f"- {p} ({n} bytes)" for p, n in b.ctx.files] or ["- (none)"]
    if b.ctx.refused:
        header.append("Not read (outside the shared root, too deep, or a cycle):")
        header += [f"- {p}" for p in b.ctx.refused]
    if b.ctx.truncated:
        header.append(
            f"Truncated: the {max_bytes // 1024} KB limit was reached. Not loaded: "
            + ", ".join(b.ctx.dropped)
            + ". Read them directly if you need them."
        )
    header.append(
        "These files are already loaded for this session. Do not read them again."
    )
    b.ctx.text = (
        "\n".join(header) + "\n\n" + "\n".join(b.sections) + "[END CHANNEL CONTEXT]\n"
    )
    return b.ctx
