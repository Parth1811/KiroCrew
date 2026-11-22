"""systemd readiness and watchdog notifications, standard library only.

When systemd starts the gateway from a ``Type=notify`` unit it sets
``NOTIFY_SOCKET``. The gateway then tells systemd three things over that socket:

- ``READY=1`` once boot has finished and the dashboard is serving, so
  ``systemctl start`` returns only when the gateway can answer.
- ``WATCHDOG=1`` at half the unit's ``WatchdogSec`` while the event loop is
  alive. The heartbeat runs ON the main event loop, so a loop that is wedged
  stops beating and systemd restarts the service.
- ``STOPPING=1`` when shutdown begins.

Without ``NOTIFY_SOCKET`` (a foreground run, launchd, Windows, a ``Type=simple``
unit) every call here is a no-op, so nothing changes for those installs.

Only the Unix-socket forms of ``NOTIFY_SOCKET`` are handled: a filesystem path
(``/run/systemd/notify``) and the abstract namespace (``@name``). Any other form
is ignored. Sends never block: the socket is non-blocking, and a failed send is
logged at debug level and dropped, because a missed heartbeat is the right
outcome when the notify socket is unusable.
"""

from __future__ import annotations

import asyncio
import logging
import os
import socket
from typing import Protocol

logger = logging.getLogger(__name__)


class _ShutdownSignal(Protocol):
    def is_set(self) -> bool: ...

    async def wait(self) -> bool: ...


def notify_address() -> str | None:
    """Return the socket address from ``NOTIFY_SOCKET``, or None when unusable."""
    raw = os.environ.get("NOTIFY_SOCKET", "")
    if not raw or getattr(socket, "AF_UNIX", None) is None:
        return None
    if raw.startswith("@"):
        return "\0" + raw[1:]
    if raw.startswith("/"):
        return raw
    return None


def notify(state: str) -> bool:
    """Send one notify datagram. Returns True when it was handed to the socket."""
    address = notify_address()
    if address is None:
        return False
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as sock:
            sock.setblocking(False)
            sock.connect(address)
            sock.send(state.encode("utf-8"))
    except OSError:
        logger.debug("systemd notify %r not sent", state.split("\n", 1)[0], exc_info=True)
        return False
    return True


def watchdog_interval() -> float | None:
    """Seconds between heartbeats, or None when systemd asked for no watchdog.

    systemd sets ``WATCHDOG_USEC`` to the unit's ``WatchdogSec`` and, when the
    variable may be inherited by children, ``WATCHDOG_PID`` to the process it
    expects to hear from. The heartbeat is half the timeout, the interval the
    systemd documentation recommends.
    """
    raw_usec = os.environ.get("WATCHDOG_USEC", "")
    raw_pid = os.environ.get("WATCHDOG_PID", "")
    if not raw_usec:
        return None
    if raw_pid and raw_pid != str(os.getpid()):
        return None
    try:
        usec = int(raw_usec)
    except ValueError:
        return None
    if usec <= 0:
        return None
    return usec / 1_000_000 / 2


async def run_systemd_watchdog(shutdown_event: _ShutdownSignal) -> None:
    """Report READY, beat the watchdog until shutdown, then report STOPPING.

    Start it as a tracked task once boot has finished. Returns at once when the
    process was not started by a notify-aware systemd unit.
    """
    if notify_address() is None:
        return
    notify("READY=1\nSTATUS=Gateway running")
    interval = watchdog_interval()
    if interval is None:
        await shutdown_event.wait()
    else:
        logger.info("systemd watchdog heartbeat every %.1fs", interval)
        while not shutdown_event.is_set():
            notify("WATCHDOG=1")
            try:
                await asyncio.wait_for(shutdown_event.wait(), timeout=interval)
            except (TimeoutError, asyncio.TimeoutError):
                continue
    notify("STOPPING=1")
