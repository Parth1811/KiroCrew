"""slack.context_root: session-start context for single-session channels."""

import os
from types import SimpleNamespace

import pytest

from kiro_crew.slack.channel_context import MAX_IMPORT_DEPTH, build_channel_context


def _write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    return str(path)


@pytest.fixture
def share(tmp_path):
    share = tmp_path / "shared"
    root = share / "space"
    _write(root / "steering" / "b.md", "B steering\n")
    _write(root / "steering" / "a.md", "A steering\n")
    _write(root / "steering" / "notes.txt", "not markdown\n")
    _write(root / "slack_channels" / "chan" / "context.md", "channel ctx\n")
    _write(share / "CLAUDE.md", "top claude\n@space/USER.md\n")
    _write(root / "USER.md", "user file\n")
    _write(share / "repos" / "proj" / "CLAUDE.md", "proj claude\n")
    (share / "repos" / "proj" / "sub").mkdir()
    return SimpleNamespace(share=share, root=root)


def _paths(ctx, share):
    return [os.path.relpath(p, share) for p, _ in ctx.files]


def test_order_and_imports(share):
    ctx = build_channel_context(
        root=str(share.root),
        channel_id="C1",
        channel_name="chan",
        cwd=str(share.share / "repos" / "proj" / "sub"),
    )
    assert _paths(ctx, share.share) == [
        "space/steering/a.md",
        "space/steering/b.md",
        "space/slack_channels/chan/context.md",
        "CLAUDE.md",
        "space/USER.md",
        "repos/proj/CLAUDE.md",
    ]
    text = ctx.text
    assert text.index("A steering") < text.index("B steering") < text.index("channel ctx")
    assert text.index("top claude") < text.index("user file") < text.index("proj claude")
    assert "@space/USER.md" not in text
    assert "Channel: #chan (C1)" in text
    assert f"Working folder: {share.share / 'repos' / 'proj' / 'sub'}" in text
    assert "not markdown" not in text
    assert not ctx.truncated and not ctx.refused


def test_import_outside_shared_root_is_refused(share, tmp_path):
    secret = _write(tmp_path / "outside" / "secret.md", "SECRET\n")
    _write(share.share / "repos" / "proj" / "CLAUDE.md", f"proj\n@{secret}\n")
    ctx = build_channel_context(
        root=str(share.root), channel_id="C1", channel_name="chan",
        cwd=str(share.share / "repos" / "proj"),
    )
    assert "SECRET" not in ctx.text
    assert os.path.realpath(secret) in ctx.refused
    assert "is outside" in ctx.text


def test_symlink_escaping_shared_root_is_refused(share, tmp_path):
    secret = _write(tmp_path / "outside" / "secret.md", "SECRET\n")
    os.symlink(secret, share.root / "link.md")
    ctx = build_channel_context(
        root=str(share.root), channel_id="C1", channel_name="chan", cwd=str(share.root),
        context_files=["link.md", "/etc/hostname"],
    )
    assert "SECRET" not in ctx.text
    assert os.path.realpath(secret) in ctx.refused
    assert os.path.realpath("/etc/hostname") in ctx.refused


def test_import_depth_is_capped(share):
    chain = share.root / "chain"
    for i in range(MAX_IMPORT_DEPTH + 2):
        _write(chain / f"{i}.md", f"level {i}\n@{i + 1}.md\n")
    ctx = build_channel_context(
        root=str(share.root), channel_id="C1", channel_name="chan", cwd="",
        context_files=["chain/0.md"],
    )
    assert f"level {MAX_IMPORT_DEPTH}" in ctx.text
    assert f"level {MAX_IMPORT_DEPTH + 1}" not in ctx.text
    assert "depth limit" in ctx.text


def test_import_cycle_stops(share):
    _write(share.root / "x.md", "X\n@y.md\n")
    _write(share.root / "y.md", "Y\n@x.md\n")
    ctx = build_channel_context(
        root=str(share.root), channel_id="C1", channel_name="chan", cwd="",
        context_files=["x.md"],
    )
    assert ctx.text.count("\nX\n") == 1
    assert "import cycle" in ctx.text


def test_size_cap_truncates_with_note(share):
    _write(share.root / "slack_channels" / "chan" / "context.md", "z" * 5000)
    ctx = build_channel_context(
        root=str(share.root), channel_id="C1", channel_name="chan",
        cwd=str(share.share / "repos" / "proj"), max_bytes=2048,
    )
    assert ctx.truncated
    assert ctx.body_bytes <= 2048
    assert any(p.endswith("context.md") for p in ctx.dropped)
    assert "Truncated" in ctx.text
    assert "z" * 5000 not in ctx.text


def test_missing_files_are_skipped(share):
    ctx = build_channel_context(
        root=str(share.root), channel_id="C9", channel_name="nochan",
        cwd=str(share.share / "repos" / "none"), context_files=["missing.md"],
    )
    assert "nochan" in ctx.text
    assert not any(p.endswith("missing.md") for p, _ in ctx.files)
    _write(share.share / "CLAUDE.md", "top\n@gone.md\n")
    ctx = build_channel_context(root=str(share.root), channel_id="C9", channel_name="", cwd="")
    assert "does not exist" in ctx.text


def test_unset_or_missing_root_builds_nothing(tmp_path):
    assert build_channel_context(root="", channel_id="C1", channel_name="c", cwd="") is None
    assert (
        build_channel_context(root=str(tmp_path / "nope"), channel_id="C1", channel_name="c", cwd="")
        is None
    )


# ── dispatch: which sessions get it ──


def _fake_config(monkeypatch, share, root):
    import kiro_crew.config as config_mod

    channel = SimpleNamespace(cwd=str(share.share / "repos" / "proj"), context_files=[])
    cfg = SimpleNamespace(
        slack=SimpleNamespace(
            context_root=root, tracking_channels=[{"channel_id": "C1", "name": "chan"}]
        ),
        channel_config=lambda cid: channel,
    )
    monkeypatch.setattr(config_mod.KiroCrewConfig, "load", classmethod(lambda cls: cfg))


def test_dispatch_channel_session_gets_context(monkeypatch, share):
    from kiro_crew.messaging.dispatch import _channel_session_context

    _fake_config(monkeypatch, share, str(share.root))
    text = _channel_session_context("slack:C1")
    assert "Channel: #chan (C1)" in text
    assert "channel ctx" in text and "proj claude" in text


def test_dispatch_dm_and_thread_sessions_get_nothing(monkeypatch, share):
    from kiro_crew.messaging.dispatch import _channel_session_context

    _fake_config(monkeypatch, share, str(share.root))
    assert _channel_session_context("slack:D1") == ""
    assert _channel_session_context("slack:C1:1700000000.1") == ""
    assert _channel_session_context("dashboard:abc") == ""


def test_dispatch_off_without_context_root(monkeypatch, share):
    from kiro_crew.messaging.dispatch import _channel_session_context

    _fake_config(monkeypatch, share, "")
    assert _channel_session_context("slack:C1") == ""


# ── hard cwd ──


def test_channel_cwd_moved(monkeypatch, tmp_path):
    import kiro_crew.messaging.dispatch as dispatch
    from kiro_crew.session_allocation_parts.get_or_create import _channel_cwd_moved

    configured = tmp_path / "configured"
    configured.mkdir()
    monkeypatch.setattr(
        dispatch, "_channel_session_cwd", lambda key: str(configured) if key == "slack:C1" else ""
    )
    assert _channel_cwd_moved("slack:C1", str(tmp_path / "old"))
    assert not _channel_cwd_moved("slack:C1", str(configured))
    assert not _channel_cwd_moved("slack:C1", "")
    assert not _channel_cwd_moved("slack:D1", str(tmp_path / "old"))


def test_channel_config_reads_context_files():
    from kiro_crew.config.sections_slack import ChannelConfig

    cfg = ChannelConfig.from_dict({"activation": "always", "context_files": ["a.md", 3, ""]})
    assert cfg.context_files == ["a.md"]
    assert ChannelConfig.from_dict({}).context_files == []
