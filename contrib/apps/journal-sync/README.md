# Journal Sync

A Kiro Crew app with one script cron. Each run lists recent sessions through the
core `list_sessions` tool (optionally with the gateway's one-line summaries),
keeps the sessions active since the last run, and appends one line per session to
`<folder>/YYYY-MM-DD.md` under a `## HH:MM UTC sync` heading. Files are opened in
append mode with mode 0660, so a shared group folder stays group-writable.

## Setup

1. `kirocrew app install <path to this folder>` and `kirocrew app enable journal-sync`.
2. On the Schedule page, edit the `sync` cron message, for example
   `{"folder": "/srv/shared/journal", "limit": 50, "summarize": true}`.
3. Enable the cron. The first run stores a watermark in `<folder>/.journal-sync.json`
   and writes nothing.

## Notes

- Text comes from the gateway's own session listing, which skips incognito
  sessions and redacts its output before the script sees it.
- `summarize: true` asks the gateway for summaries, which uses a model call per run.
  Set it to false to write titles and message counts only.
- The script runs in the cron sandbox. The target folder must be writable from it.
