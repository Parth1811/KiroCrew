"""Tests for the systemd notify helper (READY, WATCHDOG, STOPPING)."""

from __future__ import annotations

import asyncio
import os
import socket
import sys
import tempfile
from pathlib import Path

import pytest

from kiro_crew import sd_notify

pytestmark = pytest.mark.skipif(
    sys.platform == "win32" or getattr(socket, "AF_UNIX", None) is None,
    reason="systemd notify sockets are Unix datagram sockets",
)


class _Event:
    def __init__(self) -> None:
        self._e = asyncio.Event()

    def is_set(self) -> bool:
        return self._e.is_set()

    def set(self) -> None:
        self._e.set()

    async def wait(self) -> bool:
        await self._e.wait()
        return True


@pytest.fixture
def notify_socket(monkeypatch: pytest.MonkeyPatch):
    # A short directory keeps the socket path under the 108-byte AF_UNIX limit.
    with tempfile.TemporaryDirectory(prefix="sdn") as tmp:
        path = str(Path(tmp) / "n.sock")
        sock = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
        sock.bind(path)
        sock.setblocking(False)
        monkeypatch.setenv("NOTIFY_SOCKET", path)
        monkeypatch.delenv("WATCHDOG_USEC", raising=False)
        monkeypatch.delenv("WATCHDOG_PID", raising=False)
        try:
            yield sock
        finally:
            sock.close()


def _drain(sock: socket.socket) -> list[str]:
    out: list[str] = []
    while True:
        try:
            out.append(sock.recv(4096).decode())
        except BlockingIOError:
            return out


def test_no_socket_is_a_no_op(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("NOTIFY_SOCKET", raising=False)
    assert sd_notify.notify_address() is None
    assert sd_notify.notify("READY=1") is False

    event = _Event()
    asyncio.run(asyncio.wait_for(sd_notify.run_systemd_watchdog(event), timeout=1))


def test_address_forms(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("NOTIFY_SOCKET", "@crew-notify")
    assert sd_notify.notify_address() == "\0crew-notify"
    monkeypatch.setenv("NOTIFY_SOCKET", "/run/x.sock")
    assert sd_notify.notify_address() == "/run/x.sock"
    monkeypatch.setenv("NOTIFY_SOCKET", "vsock:2:1234")
    assert sd_notify.notify_address() is None


def test_watchdog_interval(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("WATCHDOG_PID", raising=False)
    monkeypatch.delenv("WATCHDOG_USEC", raising=False)
    assert sd_notify.watchdog_interval() is None
    monkeypatch.setenv("WATCHDOG_USEC", "120000000")
    assert sd_notify.watchdog_interval() == 60.0
    monkeypatch.setenv("WATCHDOG_USEC", "0")
    assert sd_notify.watchdog_interval() is None
    monkeypatch.setenv("WATCHDOG_USEC", "abc")
    assert sd_notify.watchdog_interval() is None
    monkeypatch.setenv("WATCHDOG_USEC", "120000000")
    monkeypatch.setenv("WATCHDOG_PID", str(os.getpid() + 1))
    assert sd_notify.watchdog_interval() is None
    monkeypatch.setenv("WATCHDOG_PID", str(os.getpid()))
    assert sd_notify.watchdog_interval() == 60.0


def test_ready_heartbeat_and_stopping(
    notify_socket: socket.socket, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("WATCHDOG_USEC", "100000")  # 0.1s timeout, 0.05s beat

    async def scenario() -> None:
        event = _Event()
        task = asyncio.create_task(sd_notify.run_systemd_watchdog(event))
        await asyncio.sleep(0.2)
        event.set()
        await asyncio.wait_for(task, timeout=1)

    asyncio.run(scenario())
    messages = _drain(notify_socket)
    assert messages[0].startswith("READY=1")
    assert messages.count("WATCHDOG=1") >= 2
    assert messages[-1] == "STOPPING=1"


def test_ready_without_watchdog(notify_socket: socket.socket) -> None:
    async def scenario() -> None:
        event = _Event()
        task = asyncio.create_task(sd_notify.run_systemd_watchdog(event))
        await asyncio.sleep(0.05)
        event.set()
        await asyncio.wait_for(task, timeout=1)

    asyncio.run(scenario())
    messages = _drain(notify_socket)
    assert messages[0].startswith("READY=1")
    assert "WATCHDOG=1" not in messages
    assert messages[-1] == "STOPPING=1"


def test_send_failure_is_swallowed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("NOTIFY_SOCKET", "/nonexistent-dir/none.sock")
    assert sd_notify.notify("WATCHDOG=1") is False
