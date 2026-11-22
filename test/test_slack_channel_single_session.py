"""slack.channel_single_session: a tracked channel runs as one session."""

import time

import kiro_crew.slack.transport_dispatch as td


def _pin(monkeypatch, ids, root=True):
    monkeypatch.setitem(td._SINGLE_CH_CACHE, "at", time.monotonic() + 3600)
    monkeypatch.setitem(td._SINGLE_CH_CACHE, "ids", frozenset(ids))
    monkeypatch.setitem(td._SINGLE_CH_CACHE, "root", root)


def test_tracked_channel_keys_by_channel(monkeypatch):
    _pin(monkeypatch, {"C1"})
    assert td.flat_dm_session_key("C1", None, enabled=False) == "slack:C1"


def test_thread_reply_joins_the_channel_session(monkeypatch):
    _pin(monkeypatch, {"C1"})
    assert td.flat_dm_session_key("C1", "1700000000.1", enabled=False) == "slack:C1"


def test_untracked_channel_keeps_per_message_sessions(monkeypatch):
    _pin(monkeypatch, {"C1"})
    assert td.flat_dm_session_key("C2", None, enabled=True) is None


def test_dm_behaviour_unchanged(monkeypatch):
    _pin(monkeypatch, set())
    assert td.flat_dm_session_key("D9", None, enabled=True) == "slack:D9"
    assert td.flat_dm_session_key("D9", None, enabled=False) is None
