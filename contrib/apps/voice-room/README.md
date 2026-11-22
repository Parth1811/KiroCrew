# Voice Room

A Kiro Crew app for talking to sessions by voice. One page, two modes, picked
with the toggle at the top of the talk card.

## Push-to-talk

1. Pick a session from the list.
2. Hold the Talk button, or hold the space bar while the page has focus, and speak.
3. On release the clip is uploaded to `POST /api/stt/transcribe`.
4. The transcript is shown and sent to the session through the host sessions API.
5. When the session finishes its turn, the newest assistant message is read
   back through `POST /api/voice/synthesize`. The audio arrives on the
   `voice_complete` event. Stop cancels it through `POST /api/voice/cancel`.

## Hands-free

Press Listen once. The microphone stays open until you press Stop or switch
back to push-to-talk.

- **Capture** (`src/live.ts`): 16 kHz mono 16-bit PCM in 100 ms batches over
  `/api/ws/stt`. The gateway's local recogniser runs its own voice detector and
  sends `partial` and `final` frames. Its sessions have a duration cap, so the
  page reconnects with a 1, 2, 4, then 10 second backoff, and keeps up to 5
  seconds of audio while it does. Configuration errors (streaming off, the
  speech extra missing) stop instead of retrying.
- **Utterances** (`src/utterance.ts`): finals are joined until the room has
  been quiet for 1.1 seconds, so a pause for breath does not split a request.
  An `endpoint` frame (when the gateway has semantic endpointing on) commits at
  once. Recogniser filler such as `[BLANK_AUDIO]` is dropped.
- **Routing** (`src/router.ts`), no model call:
  - "stop", "be quiet": stop the reply.
  - "what's next", "switch to X", "any updates (on X)": answered on the page.
  - "tell X to ...", "ask X ...", "X, ...": sent to the session whose title
    matches X, with the address removed.
  - anything else: the session you last spoke to (for 30 minutes), else the one
    picked in the list, else the newest.
- **Barge-in** (`src/bargein.ts`): while a reply plays the microphone stays
  open. Two or more words that are not the reply's own echo, or one stop word
  ("stop", "wait"), cancel playback. The browser's echo cancellation does most
  of the work; a transcript that mostly repeats the reply is ignored.

Only one reply is awaited at a time. A new request to another session while
one is pending replaces the wait, so the earlier reply is not spoken (it is
still in that session).

## Voice commands (H1)

`src/tools.ts` holds three commands named with the app prefix, so a backend can
serve the same names as agent tools later:

| Name | Says |
|------|------|
| `voice_room_next_steps` | Sessions waiting for you or for a tool approval, then the ones still working |
| `voice_room_switch_session` | Makes the named session the target |
| `voice_room_updates` | With a name, that session's newest reply if you have not heard it; without one, which sessions have something new |

They run on the page from the session list, so they need no model and no
credentials. They are not registered as agent tools: the gateway lists
`agentTools` only for first-party apps today (see
`docs/app-kit/manifest-reference.md`), so an installed app's block would list
nothing.

## Requirements

- Speech-to-text enabled in Settings, Voice, with streaming on for hands-free.
  The local provider needs `pywhispercpp` in the gateway's Python environment.
- Text-to-speech: the `system` provider, which on Linux needs `espeak-ng` in
  `/usr/bin`.

No backend and no cloud credentials.

## Build and install

```bash
cd ui
npm install        # or link an existing node_modules with react and vite
npm run build      # writes ui/dist/index.mjs
cp dist/index.mjs ../dist/index.mjs
kirocrew app install /path/to/voice-room
kirocrew app enable voice-room
```

The gateway picks the app up after a restart.

## Tests

`npx vitest run` from `ui/`. Covers reply cleanup, utterance assembly, frame
parsing and backoff, routing, the three voice commands, and barge-in.
