import json
import os
from datetime import UTC, datetime

from backend.sync import parse_config, parse_session_list, sync, STATE_FILE

SAMPLE = (
    "\U0001f5c2\ufe0f Sessions across all workspaces (2, newest first):\n"
    "\n---\n**Fix login bug**  \u00b7  `dash:abc`\n"
    "_agent=dev  \u00b7  ~12 msgs  \u00b7  last active 2026-11-22T10:15 UTC  \u00b7  created 2026-11-22T09:00_\n"
    "\nPatched the token refresh and added a test.\n"
    "\n---\n**Notes**  \u00b7  `dash:def`\n"
    "_~3 msgs  \u00b7  last active 2026-11-21T23:50 UTC_\n"
)


def at(s):
    return datetime.strptime(s, "%Y-%m-%dT%H:%M").replace(tzinfo=UTC)


def test_parse_rows():
    rows = parse_session_list(SAMPLE)
    assert [r.key for r in rows] == ["dash:abc", "dash:def"]
    assert rows[0].title == "Fix login bug"
    assert rows[0].messages == 12
    assert rows[0].summary == "Patched the token refresh and added a test."
    assert rows[1].summary == ""
    assert rows[1].last_active == at("2026-11-21T23:50")


def test_config_defaults_and_bounds():
    assert parse_config("")["folder"] == "~/journal"
    cfg = parse_config('{"folder": "/x", "limit": 500, "bogus": 1}')
    assert cfg == {"folder": "/x", "limit": 100, "summarize": True}
    assert parse_config("/plain/path")["folder"] == "/plain/path"


def test_first_run_only_sets_watermark(tmp_path):
    n, written = sync(SAMPLE, tmp_path, at("2026-11-22T11:00"))
    assert n == 0 and written == []
    state = json.loads((tmp_path / STATE_FILE).read_text())
    assert state["watermark"] == "2026-11-22T11:00"
    assert not list(tmp_path.glob("*.md"))


def test_writes_only_changed_and_appends(tmp_path):
    (tmp_path / STATE_FILE).write_text(json.dumps({"watermark": "2026-11-21T12:00", "seen": {}}))
    n, written = sync(SAMPLE, tmp_path, at("2026-11-22T11:00"))
    assert n == 2
    assert sorted(p.name for p in written) == ["2026-11-21.md", "2026-11-22.md"]
    day = (tmp_path / "2026-11-22.md").read_text()
    assert day.startswith("# Journal 2026-11-22\n")
    assert "Fix login bug" in day and "Patched the token refresh" in day
    # Same list again: nothing new, file untouched.
    before = day
    n2, _ = sync(SAMPLE, tmp_path, at("2026-11-22T12:00"))
    assert n2 == 0
    assert (tmp_path / "2026-11-22.md").read_text() == before
    # Session becomes active again: appended under a new heading, old text kept.
    later = SAMPLE.replace("2026-11-22T10:15", "2026-11-22T12:40")
    n3, _ = sync(later, tmp_path, at("2026-11-22T13:00"))
    assert n3 == 1
    after = (tmp_path / "2026-11-22.md").read_text()
    assert after.startswith(before)
    assert after.count("## ") == 2


def test_older_than_watermark_ignored(tmp_path):
    (tmp_path / STATE_FILE).write_text(json.dumps({"watermark": "2026-11-22T10:00", "seen": {}}))
    n, _ = sync(SAMPLE, tmp_path, at("2026-11-22T11:00"))
    assert n == 1  # only the 10:15 session


def test_group_writable_modes(tmp_path):
    old = os.umask(0o007)
    try:
        (tmp_path / STATE_FILE).write_text(json.dumps({"watermark": "2026-11-21T00:00", "seen": {}}))
        sync(SAMPLE, tmp_path, at("2026-11-22T11:00"))
    finally:
        os.umask(old)
    mode = (tmp_path / "2026-11-22.md").stat().st_mode & 0o777
    assert mode == 0o660
    assert (tmp_path / STATE_FILE).stat().st_mode & 0o777 == 0o660
