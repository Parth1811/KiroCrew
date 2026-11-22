# Voice Room

A Kiro Crew app for talking to sessions by voice.

Stage 1 (this version) is push-to-talk:

1. Pick a session from the list.
2. Hold the Talk button, or hold the space bar while the page has focus, and speak.
3. On release the clip is uploaded to `POST /api/stt/transcribe`.
4. The transcript is shown and sent to the session through the host sessions API.
5. When the session finishes its turn, the newest assistant message is read
   back through `POST /api/voice/synthesize`. The audio arrives on the
   `voice_complete` event. Stop cancels it through `POST /api/voice/cancel`.

No backend and no cloud credentials. Speech goes through whatever providers the
gateway already has configured (local Whisper and piper work).

Later stages: hands-free mode on `/api/ws/stt` with a router turn and barge-in,
then agent tools for "what's next", "switch to X" and "what changed".

## Build and install

```bash
cd ui
npm install        # or link an existing node_modules with react and vite
npm run build      # writes ui/dist/index.mjs
cp -r dist ../dist
kirocrew app install /path/to/voice-room
kirocrew app enable voice-room
```

The gateway picks the app up after a restart.

## Tests

`ui/src/reply.test.ts` covers the pure helpers (reply extraction and text
cleanup for speech). Run with `npx vitest run` from `ui/`.
