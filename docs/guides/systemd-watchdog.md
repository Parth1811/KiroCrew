# systemd readiness and watchdog

The gateway speaks the systemd notify protocol when systemd starts it from a
`Type=notify` unit. It sends `READY=1` after boot finishes and the dashboard is
serving, `WATCHDOG=1` at half of `WatchdogSec` while the event loop runs, and
`STOPPING=1` when shutdown starts. The heartbeat runs on the main event loop, so a
wedged loop stops it and systemd restarts the gateway.

Without `NOTIFY_SOCKET` (foreground runs, launchd, Windows, `Type=simple` units)
nothing is sent and behaviour is unchanged. Code: `src/kiro_crew/sd_notify.py`.

## Turning it on

Upgrade the gateway first. A `Type=notify` unit on a gateway without this code
never receives `READY=1`, so systemd kills it when `TimeoutStartSec` runs out.

Then add a drop-in, for example `systemctl edit kirocrew` (use your unit name):

```ini
[Service]
Type=notify
NotifyAccess=main
WatchdogSec=120
TimeoutStartSec=300
Restart=on-failure
```

- `NotifyAccess=main` accepts notifications only from the gateway process, not
  from agent subprocesses.
- `WatchdogSec=120` gives a 60 second heartbeat. A loop stall longer than 120
  seconds triggers a restart. Do not set it lower than the longest stall you
  accept from a slow disk or a large session restore.
- `TimeoutStartSec` must cover a cold boot, which can include a dependency
  repair. Keep it generous.

Run `systemctl daemon-reload`, then restart the service. `systemctl status`
shows `Status: "Gateway running"` once `READY=1` arrives.

## Checking it

- `systemctl show kirocrew -p WatchdogUSec -p Type` shows the active settings.
- The gateway log has `systemd watchdog heartbeat every 60.0s` at boot.
- A watchdog restart appears in `journalctl -u kirocrew` as
  `Watchdog timeout (limit 2min)!`.
