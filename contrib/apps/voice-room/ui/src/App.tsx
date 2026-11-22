/**
 * Voice Room: talk to your sessions.
 *
 * Push-to-talk: hold Talk (or the space bar), speak, release. The clip goes to
 * the gateway's batch speech-to-text and the transcript to the picked session.
 *
 * Hands-free: the microphone stays open on the gateway's streaming
 * speech-to-text. Each finished utterance is routed (router.ts) to a session
 * named in it, else the one last spoken to, else the picked one, and the reply
 * is read back. Speaking while a reply plays stops it (bargein.ts). "What's
 * next", "switch to X" and "any updates" are answered on the page (tools.ts).
 */
import { useAppApi, useAppEvents, useHostSessions } from '@kirocrew/app-sdk'
import { Badge, Btn, Card, CardTitle, EmptyState, PageHeader, SegmentedControl } from '@kirocrew/app-sdk/ui'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PushToTalk } from './recorder'
import { base64ToBytes, latestReply, requestId, speakable, type SlotMessage } from './reply'
import { LiveListener, type ListenState } from './live'
import { UtteranceAssembler } from './utterance'
import { matchSession, route, type SessionLite } from './router'
import { isEcho, shouldBargeIn } from './bargein'
import { voiceRoomNextSteps, voiceRoomSwitchSession, voiceRoomUpdates, type ToolAnswer } from './tools'

type Mode = 'ptt' | 'live'
type Phase = 'idle' | 'recording' | 'transcribing' | 'sending' | 'waiting' | 'speaking' | 'error'

const PHASE_LABEL: Record<Phase, string> = {
  idle: 'Ready',
  recording: 'Listening',
  transcribing: 'Transcribing',
  sending: 'Sending',
  waiting: 'Waiting for the reply',
  speaking: 'Speaking',
  error: 'Something went wrong',
}

const LISTEN_LABEL: Record<ListenState, string> = {
  off: 'Not listening',
  connecting: 'Connecting',
  preparing: 'Loading the speech model',
  listening: 'Listening',
  reconnecting: 'Reconnecting',
  error: 'Stopped',
}

const REPLY_TIMEOUT_MS = 10 * 60 * 1000
const MIN_CLIP_MS = 350
/** After playback ends, a transcript that matches the reply is still treated as echo for this long. */
const ECHO_TAIL_MS = 2500

interface Turn {
  heard: string
  reply: string
  at: number
  to?: string
}

function readJson<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? '') as T } catch { return fallback }
}

export default function VoiceRoom() {
  const api = useAppApi()
  const hs = useHostSessions()
  const ptt = useRef<PushToTalk | null>(null)
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem('voice-room:mode') === 'live' ? 'live' : 'ptt'))
  const [target, setTarget] = useState<string>(() => localStorage.getItem('voice-room:target') ?? '')
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState('')
  const [level, setLevel] = useState(0)
  const [speak, setSpeak] = useState<boolean>(() => localStorage.getItem('voice-room:speak') !== 'off')
  const [sttReady, setSttReady] = useState<boolean | null>(null)
  const [turns, setTurns] = useState<Turn[]>([])
  const [listen, setListen] = useState<ListenState>('off')
  const [caption, setCaption] = useState('')
  const [lastRoute, setLastRoute] = useState('')
  const audio = useRef<HTMLAudioElement | null>(null)
  const pendingSynth = useRef<{ slot: string; id: string } | null>(null)
  const waitFor = useRef<{ slot: string; before: string; sawRunning: boolean; timer: number } | null>(null)
  const live = useRef<LiveListener | null>(null)
  const assembler = useRef(new UtteranceAssembler())
  const spoken = useRef<{ text: string; endedAt: number }>({ text: '', endedAt: 0 })
  const lastTarget = useRef<{ key: string; at: number } | undefined>(undefined)
  const heard = useRef<Record<string, number>>(readJson('voice-room:heard', {}))
  const phaseRef = useRef<Phase>('idle')
  phaseRef.current = phase

  const sessions = hs.sessions ?? []
  const lite: SessionLite[] = useMemo(() => sessions.map((s) => ({
    key: s.key,
    title: s.title,
    lastActive: s.lastActive,
    running: s.running,
    waitingForInput: s.waitingForInput,
    lastMessage: s.lastMessage,
    messageCount: s.messageCount,
    pendingTool: s.pendingApproval?.tool,
  })), [sessions])
  const liteRef = useRef(lite)
  liteRef.current = lite

  useEffect(() => { localStorage.setItem('voice-room:target', target) }, [target])
  useEffect(() => { localStorage.setItem('voice-room:speak', speak ? 'on' : 'off') }, [speak])
  useEffect(() => { localStorage.setItem('voice-room:mode', mode) }, [mode])

  const markHeard = useCallback((slot: string) => {
    const s = liteRef.current.find((x) => x.key === slot)
    if (!s) return
    heard.current = { ...heard.current, [slot]: s.messageCount ?? 0 }
    localStorage.setItem('voice-room:heard', JSON.stringify(heard.current))
  }, [])

  // Default to the newest session once the list arrives.
  useEffect(() => {
    if (!target && sessions.length) setTarget(sessions[0].key)
  }, [sessions, target])

  useEffect(() => {
    api.get<{ available?: boolean; ok?: boolean }>('/api/stt/status')
      .then((s) => setSttReady(Boolean(s?.available ?? s?.ok)))
      .catch(() => setSttReady(false))
    return () => { ptt.current?.close(); live.current?.stop() }
  }, [api])

  // Input meter while recording or listening.
  useEffect(() => {
    if (phase !== 'recording' && listen !== 'listening') { setLevel(0); return }
    let raf = 0
    const tick = () => {
      setLevel((listen === 'listening' ? live.current?.level() : ptt.current?.level()) ?? 0)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [phase, listen])

  const fail = useCallback((msg: string) => {
    setError(msg)
    setPhase('error')
  }, [])

  const readMessages = useCallback(async (slot: string): Promise<SlotMessage[]> => {
    const detail = await api.get<{ messages?: SlotMessage[] }>(
      `/api/chat/slots/${encodeURIComponent(slot)}?limit=40`,
    )
    return detail?.messages ?? []
  }, [api])

  const stopSpeaking = useCallback(() => {
    const p = pendingSynth.current
    pendingSynth.current = null
    if (p) api.post('/api/voice/cancel', { slot: p.slot, request_id: p.id }).catch(() => {})
    if (audio.current) { audio.current.pause(); audio.current = null }
    spoken.current = { ...spoken.current, endedAt: Date.now() }
    setPhase((cur) => (cur === 'speaking' ? 'idle' : cur))
  }, [api])

  /** Speak `text` (markdown is cleaned first). `slot` may be '' for page answers. */
  const say = useCallback(async (slot: string, text: string) => {
    const words = speakable(text)
    if (!speak || !words) { setPhase('idle'); return }
    if (pendingSynth.current || audio.current) stopSpeaking()
    const id = requestId()
    pendingSynth.current = { slot, id }
    spoken.current = { text: words, endedAt: 0 }
    setPhase('speaking')
    try {
      await api.post('/api/voice/synthesize', { text: words, slot, request_id: id })
    } catch (e) {
      if (pendingSynth.current?.id === id) {
        pendingSynth.current = null
        fail('Text-to-speech failed: ' + String((e as Error)?.message ?? e))
      }
    }
  }, [api, fail, speak, stopSpeaking])

  // Audio for a synthesis arrives as an event, not in the POST response.
  useAppEvents('voice_complete', (data: unknown) => {
    const d = data as { request_id?: string; audio?: string; audioMime?: string } | null
    const p = pendingSynth.current
    if (!d || !p || d.request_id !== p.id) return
    pendingSynth.current = null
    if (!d.audio) { setPhase('idle'); return }
    const url = URL.createObjectURL(new Blob([base64ToBytes(d.audio)], { type: d.audioMime || 'audio/wav' }))
    const el = new Audio(url)
    audio.current = el
    const done = () => {
      URL.revokeObjectURL(url)
      if (audio.current === el) {
        audio.current = null
        spoken.current = { ...spoken.current, endedAt: Date.now() }
        setPhase('idle')
      }
    }
    el.onended = done
    el.play().catch(done)
  })

  const finishWait = useCallback(async () => {
    const w = waitFor.current
    if (!w) return
    waitFor.current = null
    window.clearTimeout(w.timer)
    try {
      const reply = latestReply(await readMessages(w.slot))
      const fresh = reply && reply !== w.before ? reply : ''
      setTurns((prev) => {
        const next = [...prev]
        const i = next.map((t) => t.to).lastIndexOf(w.slot)
        const at = i >= 0 ? i : next.length - 1
        if (at >= 0) next[at] = { ...next[at], reply: fresh || '(no new reply)' }
        return next
      })
      if (fresh) { markHeard(w.slot); await say(w.slot, fresh) }
      else setPhase('idle')
    } catch (e) {
      fail('Could not read the reply: ' + String((e as Error)?.message ?? e))
    }
  }, [fail, markHeard, readMessages, say])

  // Turn end: the chat_done frame, or the session list showing running then idle.
  useAppEvents('chat_done', (data: unknown) => {
    const d = data as { slot?: string; key?: string; continuing?: boolean } | null
    const w = waitFor.current
    if (!w || !d || d.continuing) return
    if ((d.slot ?? d.key) === w.slot) void finishWait()
  })
  useEffect(() => {
    const w = waitFor.current
    if (!w) return
    const s = sessions.find((x) => x.key === w.slot)
    if (!s) return
    if (s.running) w.sawRunning = true
    else if (w.sawRunning) void finishWait()
  }, [sessions, finishWait])

  const send = useCallback(async (slot: string, text: string) => {
    setPhase('sending')
    let before = ''
    try { before = latestReply(await readMessages(slot)) } catch { /* history is optional */ }
    const res = await hs.send(slot, text)
    if (res.status !== 'dispatched' && res.status !== 'queued' && res.status !== 'unknown') {
      fail(`The session did not take the message (${res.status}${res.reason ? ': ' + res.reason : ''}).`)
      return
    }
    setTurns((prev) => [...prev.slice(-19), { heard: text, reply: '', at: Date.now(), to: slot }])
    setPhase('waiting')
    // One reply is awaited at a time; a newer send replaces the older wait.
    if (waitFor.current) window.clearTimeout(waitFor.current.timer)
    waitFor.current = {
      slot,
      before,
      sawRunning: false,
      timer: window.setTimeout(() => { void finishWait() }, REPLY_TIMEOUT_MS),
    }
  }, [fail, finishWait, hs, readMessages])

  // ---- Hands-free ----------------------------------------------------------

  const titleOf = useCallback((key: string) => liteRef.current.find((s) => s.key === key)?.title || key, [])

  const handleUtterance = useCallback(async (text: string) => {
    const sp = spoken.current
    const playing = phaseRef.current === 'speaking'
    if ((playing || Date.now() - sp.endedAt < ECHO_TAIL_MS) && isEcho(text, sp.text)) {
      setLastRoute(`Ignored (sounded like the reply): ${text}`)
      return
    }
    const r = route(text, liteRef.current, { now: Date.now(), lastTarget: lastTarget.current, picked: target })
    const note = (say: string) => setTurns((prev) => [...prev.slice(-19), { heard: text, reply: say, at: Date.now() }])
    switch (r.kind) {
      case 'stop':
        stopSpeaking()
        setLastRoute('Stopped')
        return
      case 'none':
        setLastRoute(`Not sent: ${r.why}`)
        return
      case 'tool': {
        let answer: ToolAnswer
        if (r.tool === 'voice_room_next_steps') answer = voiceRoomNextSteps(liteRef.current)
        else if (r.tool === 'voice_room_switch_session') {
          answer = voiceRoomSwitchSession(r.session ?? '', liteRef.current)
          if (answer.target) { setTarget(answer.target); lastTarget.current = { key: answer.target, at: Date.now() } }
        } else {
          const s = r.session ? matchSession(r.session, liteRef.current, 0.5) : null
          if (r.session && !s) answer = { say: `I could not find a session called ${r.session}.` }
          else {
            let msgs: SlotMessage[] | undefined
            if (s) { try { msgs = await readMessages(s.key) } catch { msgs = undefined } }
            answer = voiceRoomUpdates(liteRef.current, heard.current, s, msgs)
            if (s) markHeard(s.key)
          }
        }
        setLastRoute(`Command: ${r.tool}`)
        note(answer.say)
        await say('', answer.say)
        return
      }
      case 'send':
        lastTarget.current = { key: r.key, at: Date.now() }
        setLastRoute(`To ${titleOf(r.key)} (${r.reason})`)
        if (phaseRef.current === 'speaking') stopSpeaking()
        await send(r.key, r.text)
    }
  }, [markHeard, readMessages, say, send, stopSpeaking, target, titleOf])

  const handlers = useRef({ handleUtterance, stopSpeaking })
  handlers.current = { handleUtterance, stopSpeaking }

  const commit = useCallback((text: string | null) => {
    setCaption('')
    if (text) void handlers.current.handleUtterance(text)
  }, [])

  const startLive = useCallback(async () => {
    setError('')
    if (phaseRef.current === 'error') setPhase('idle')
    assembler.current.reset()
    const l = new LiveListener({
      onState: (s, detail) => { setListen(s); if (s === 'error' && detail) setError(detail) },
      onPartial: (t) => {
        assembler.current.partialText(t, Date.now())
        setCaption(assembler.current.caption)
        if (shouldBargeIn(t, phaseRef.current === 'speaking', spoken.current.text)) handlers.current.stopSpeaking()
      },
      onFinal: (t) => {
        assembler.current.finalText(t, Date.now())
        setCaption(assembler.current.caption)
      },
      onEndpoint: () => commit(assembler.current.flush()),
    })
    live.current = l
    await l.start()
  }, [commit])

  const stopLive = useCallback(() => {
    live.current?.stop()
    live.current = null
    commit(assembler.current.flush())
  }, [commit])

  // Commit an utterance once the room has been quiet long enough.
  useEffect(() => {
    if (listen === 'off' || listen === 'error') return
    const t = window.setInterval(() => {
      const done = assembler.current.tick(Date.now())
      if (done) commit(done)
    }, 200)
    return () => window.clearInterval(t)
  }, [listen, commit])

  // Leaving hands-free closes the microphone.
  useEffect(() => { if (mode !== 'live') stopLive() }, [mode, stopLive])

  // ---- Push-to-talk ----------------------------------------------------------

  const pressStart = useCallback(async () => {
    if (mode !== 'ptt') return
    if (!target) { fail('Pick a session first.'); return }
    if (phase === 'speaking') stopSpeaking()
    if (phase !== 'idle' && phase !== 'error' && phase !== 'speaking') return
    setError('')
    try {
      if (!ptt.current) ptt.current = new PushToTalk()
      await ptt.current.open()
      ptt.current.start()
      setPhase('recording')
    } catch (e) {
      fail('Microphone unavailable: ' + String((e as Error)?.message ?? e))
    }
  }, [fail, mode, phase, stopSpeaking, target])

  const pressEnd = useCallback(async () => {
    if (!ptt.current?.recording) return
    const clip = await ptt.current.stop()
    if (!clip || clip.ms < MIN_CLIP_MS) { setPhase('idle'); return }
    setPhase('transcribing')
    try {
      const form = new FormData()
      form.append('audio', clip.blob, clip.filename)
      const out = await api.request<{ text?: string }>('/api/stt/transcribe', { method: 'POST', body: form })
      const text = (out?.text ?? '').trim()
      if (!text) { fail('Heard nothing. Hold the button a little longer and speak up.'); return }
      await send(target, text)
    } catch (e) {
      fail('Speech-to-text failed: ' + String((e as Error)?.message ?? e))
    }
  }, [api, fail, send, target])

  // Space bar as the talk key, unless typing in a field.
  useEffect(() => {
    if (mode !== 'ptt') return
    const typing = (el: EventTarget | null) =>
      el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || typing(e.target)) return
      e.preventDefault(); void pressStart()
    }
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || typing(e.target)) return
      e.preventDefault(); void pressEnd()
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up) }
  }, [mode, pressStart, pressEnd])

  const current = sessions.find((s) => s.key === target)
  const busy = phase === 'transcribing' || phase === 'sending' || phase === 'waiting'
  const listening = listen !== 'off' && listen !== 'error'

  return (
    <>
      <PageHeader
        title="Voice Room"
        subtitle={mode === 'ptt'
          ? 'Hold Talk or the space bar, speak, release.'
          : 'Start listening and just talk. Name a session to address it, or say what\u2019s next, switch to, or any updates.'}
      />
      <div className="px-6 pb-8 overflow-y-auto flex-1 min-h-0 grid gap-4 lg:grid-cols-[280px_1fr]">
        <Card>
          <CardTitle>Session</CardTitle>
          {!hs.can.sessions ? (
            <p className="text-sm text-muted">This page may not read the session list.</p>
          ) : sessions.length === 0 ? (
            <EmptyState icon={null} title="No sessions" subtitle="Start a chat session, then come back." />
          ) : (
            <ul className="flex flex-col gap-1 max-h-[60vh] overflow-y-auto">
              {sessions.map((s) => (
                <li key={s.key}>
                  <button
                    type="button"
                    onClick={() => { setTarget(s.key); lastTarget.current = { key: s.key, at: Date.now() } }}
                    className={`w-full text-left rounded px-2 py-1.5 text-sm ${s.key === target ? 'bg-accent/15 font-medium' : 'hover:bg-surface-2'}`}
                  >
                    <span className="block truncate">{s.title || s.key}</span>
                    <span className="block text-xs text-muted truncate">
                      {s.running ? 'working' : s.waitingForInput ? 'waiting for you' : s.agentLabel}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
              <CardTitle>{current ? current.title || current.key : 'No session picked'}</CardTitle>
              <div className="flex items-center gap-2">
                {sttReady === false && <Badge variant="warn">speech-to-text not ready</Badge>}
                {mode === 'live' && (
                  <Badge variant={listen === 'error' ? 'err' : listening ? 'aim' : 'muted'}>{LISTEN_LABEL[listen]}</Badge>
                )}
                <Badge variant={phase === 'error' ? 'err' : phase === 'idle' ? 'muted' : 'aim'}>{PHASE_LABEL[phase]}</Badge>
              </div>
            </div>
            <div className="mb-3">
              <SegmentedControl<Mode>
                ariaLabel="Voice mode"
                value={mode}
                onChange={setMode}
                segments={[
                  { key: 'ptt', label: 'Push-to-talk' },
                  { key: 'live', label: 'Hands-free' },
                ]}
              />
            </div>
            {mode === 'ptt' ? (
              <div className="flex flex-col items-center gap-3 py-4">
                <button
                  type="button"
                  aria-label="Hold to talk"
                  disabled={!target || busy || !hs.can.send}
                  onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); void pressStart() }}
                  onPointerUp={() => { void pressEnd() }}
                  onPointerCancel={() => { void pressEnd() }}
                  className={`h-28 w-28 rounded-full text-lg font-semibold select-none transition
                    ${phase === 'recording' ? 'bg-red-500 text-white scale-105' : 'bg-accent text-white'}
                    disabled:opacity-40`}
                  style={phase === 'recording' ? { boxShadow: `0 0 0 ${4 + level * 24}px rgba(239,68,68,0.25)` } : undefined}
                >
                  {phase === 'recording' ? 'Release' : 'Talk'}
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 py-4">
                <button
                  type="button"
                  aria-label={listening ? 'Stop listening' : 'Start listening'}
                  disabled={!hs.can.send}
                  onClick={() => { if (listening) stopLive(); else void startLive() }}
                  className={`h-28 w-28 rounded-full text-base font-semibold select-none transition
                    ${listening ? 'bg-red-500 text-white' : 'bg-accent text-white'} disabled:opacity-40`}
                  style={listening ? { boxShadow: `0 0 0 ${4 + level * 24}px rgba(239,68,68,0.25)` } : undefined}
                >
                  {listening ? 'Stop' : 'Listen'}
                </button>
                <p className="text-sm min-h-[1.5em] text-center max-w-md">
                  {caption ? <span>{caption}</span> : <span className="text-muted">{listening ? 'Say something.' : ''}</span>}
                </p>
                {lastRoute && <p className="text-xs text-muted text-center max-w-md">{lastRoute}</p>}
              </div>
            )}
            <div className="flex items-center justify-center gap-4 text-sm">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={speak} onChange={(e) => setSpeak(e.target.checked)} />
                Read replies aloud
              </label>
              {phase === 'speaking' && <Btn type="button" onClick={stopSpeaking}>Stop reply</Btn>}
            </div>
            {error && <p className="text-sm text-red-500 text-center mt-2">{error}</p>}
          </Card>

          <Card>
            <CardTitle>This visit</CardTitle>
            {turns.length === 0 ? (
              <p className="text-sm text-muted">What you say and what comes back shows up here.</p>
            ) : (
              <ol className="flex flex-col gap-3">
                {[...turns].reverse().map((t) => (
                  <li key={t.at} className="text-sm">
                    <p>
                      <span className="text-muted">You{t.to ? ` to ${titleOf(t.to)}` : ''}: </span>{t.heard}
                    </p>
                    <p className="whitespace-pre-wrap">
                      <span className="text-muted">Reply: </span>{t.reply || '\u2026'}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      </div>
    </>
  )
}
