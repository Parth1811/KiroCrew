"""Journal Sync cron script.

Each run asks the gateway for recent sessions (the core ``list_sessions`` tool,
which already scopes, skips incognito sessions and redacts its output), keeps
the ones whose last activity is newer than the stored watermark, and appends one
entry per session to ``<folder>/YYYY-MM-DD.md``. The watermark is a small JSON
file in the target folder, so two gateways writing the same folder do not
repeat each other's entries.

The first run records a watermark and writes nothing, so enabling the app does
not dump the whole history into today's file.
"""

from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

STATE_FILE = ".journal-sync.json"
DEFAULTS = {"folder": "~/journal", "limit": 50, "summarize": True}

_TITLE_RE = re.compile(r"^\*\*(?P<title>.+)\*\*\s+\S+\s+`(?P<key>[^`]+)`\s*$")
_ACTIVE_RE = re.compile(r"last active (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}) UTC")
_MSGS_RE = re.compile(r"~(\d+) msgs")


@dataclass
class SessionRow:
    key: str
    title: str
    last_active: datetime | None
    messages: int
    summary: str


def parse_config(message: str) -> dict:
    """Read the cron message as JSON settings, falling back to defaults."""
    cfg = dict(DEFAULTS)
    if message and message.strip():
        try:
            data = json.loads(message)
        except ValueError:
            data = {"folder": message.strip()}
        if isinstance(data, dict):
            cfg.update({k: v for k, v in data.items() if k in DEFAULTS})
    try:
        cfg["limit"] = max(1, min(100, int(cfg["limit"])))
    except (TypeError, ValueError):
        cfg["limit"] = DEFAULTS["limit"]
    cfg["summarize"] = bool(cfg["summarize"])
    cfg["folder"] = str(cfg["folder"])
    return cfg


def parse_session_list(text: str) -> list[SessionRow]:
    """Parse the markdown that ``list_sessions`` returns into rows."""
    rows: list[SessionRow] = []
    for block in text.split("\n---")[1:]:
        lines = [ln for ln in block.strip("\n").splitlines()]
        if not lines:
            continue
        m = _TITLE_RE.match(lines[0].strip())
        if not m:
            continue
        meta = lines[1] if len(lines) > 1 else ""
        active = _ACTIVE_RE.search(meta)
        msgs = _MSGS_RE.search(meta)
        last = (
            datetime.strptime(active.group(1), "%Y-%m-%dT%H:%M").replace(tzinfo=UTC)
            if active
            else None
        )
        summary = " ".join(ln.strip() for ln in lines[2:] if ln.strip())
        rows.append(
            SessionRow(
                key=m.group("key"),
                title=m.group("title"),
                last_active=last,
                messages=int(msgs.group(1)) if msgs else 0,
                summary=summary,
            )
        )
    return rows


def load_state(folder: Path) -> dict:
    try:
        data = json.loads((folder / STATE_FILE).read_text())
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def save_state(folder: Path, state: dict) -> None:
    tmp = folder / (STATE_FILE + ".tmp")
    tmp.write_text(json.dumps(state, indent=1, sort_keys=True))
    os.chmod(tmp, 0o660)
    os.replace(tmp, folder / STATE_FILE)


def select_changed(rows: list[SessionRow], state: dict) -> list[SessionRow]:
    """Rows active after the watermark whose (key, last_active) is not yet written."""
    mark = state.get("watermark", "")
    seen = state.get("seen", {})
    out = []
    for r in rows:
        if r.last_active is None:
            continue
        stamp = r.last_active.strftime("%Y-%m-%dT%H:%M")
        if stamp < mark:
            continue
        if seen.get(r.key) == stamp:
            continue
        out.append(r)
    out.sort(key=lambda r: r.last_active)
    return out


def format_entry(row: SessionRow) -> str:
    body = row.summary or f"{row.messages} messages, no summary available."
    return f"- **{row.title}** (`{row.key}`, {row.messages} msgs): {body}\n"


def append_entries(folder: Path, rows: list[SessionRow], now: datetime) -> list[Path]:
    """Append entries under a ``## HH:MM UTC`` heading in each day's file."""
    by_day: dict[str, list[SessionRow]] = {}
    for r in rows:
        by_day.setdefault(r.last_active.strftime("%Y-%m-%d"), []).append(r)
    written = []
    for day, day_rows in sorted(by_day.items()):
        path = folder / f"{day}.md"
        new = not path.exists()
        text = ""
        if new:
            text += f"# Journal {day}\n"
        text += f"\n## {now:%H:%M} UTC sync\n\n" + "".join(format_entry(r) for r in day_rows)
        fd = os.open(path, os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o660)
        try:
            os.write(fd, text.encode())
        finally:
            os.close(fd)
        written.append(path)
    return written


def sync(list_text: str, folder: Path, now: datetime) -> tuple[int, list[Path]]:
    """Core of one run, separated from ``ctx`` so it can be tested."""
    folder.mkdir(parents=True, exist_ok=True)
    rows = parse_session_list(list_text)
    state = load_state(folder)
    stamp_now = now.strftime("%Y-%m-%dT%H:%M")
    if "watermark" not in state:
        save_state(folder, {"watermark": stamp_now, "seen": {}})
        return 0, []
    changed = select_changed(rows, state)
    written = append_entries(folder, changed, now) if changed else []
    seen = dict(state.get("seen", {}))
    for r in changed:
        seen[r.key] = r.last_active.strftime("%Y-%m-%dT%H:%M")
    # Keep the seen map small: only keys still at or after the watermark matter.
    seen = {k: v for k, v in seen.items() if v >= state["watermark"]}
    newest = max((r.last_active for r in changed), default=None)
    mark = newest.strftime("%Y-%m-%dT%H:%M") if newest else state["watermark"]
    save_state(folder, {"watermark": mark, "seen": seen})
    return len(changed), written


def run(ctx) -> None:
    from kiro_crew.cron_script import Skip

    cfg = parse_config(ctx.message)
    folder = Path(os.path.expanduser(cfg["folder"]))
    text = ctx.call_tool(
        "kirocrew-core",
        "list_sessions",
        {"limit": cfg["limit"], "all_workspaces": True, "summarize": cfg["summarize"]},
    )
    if not isinstance(text, str) or text.startswith("Error"):
        raise RuntimeError(f"list_sessions failed: {str(text)[:200]}")
    count, _ = sync(text, folder, datetime.now(UTC))
    if count == 0:
        raise Skip()
    print(f"journal-sync: {count} session(s) written to {folder}")
