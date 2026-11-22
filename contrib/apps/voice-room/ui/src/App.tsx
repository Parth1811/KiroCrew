/**
 * Voice Room, stage 1: push-to-talk to one session.
 *
 * Hold Talk (or the space bar), speak, release. The clip goes to the gateway's
 * batch speech-to-text, the transcript is sent to the picked session, and the
 * session's reply is spoken through the gateway's text-to-speech.
 */
import { useAppApi, useAppEvents, useHostSessions } from '@kirocrew/app-sdk'
import { Badge, Card, CardTitle, EmptyState, PageHeader } from '@kirocrew/app-sdk/ui'
import { useCallback, useEffect, useRef, useState } from 'react'
import { PushToTalk } from './recorder'
import { base64ToBytes, latestReply, requestId, speakable, type SlotMessage } from './reply'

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

const REPLY_TIMEOUT_MS = 10 * 60 * 1000
const MIN_CLIP_MS = 350

interface Turn {
  heard: string
  reply: string
  at: number
}

export default function VoiceRoom() {
  const api = useAppApi()
  const hs = useHostSessions()
  const ptt = useRef<PushToTalk | null>(null)
  const [target, setTarget] = useState<string>(() => localStorage.getItem('voice-room:target') ?? '')
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState('')
  const [level, setLevel] = useState(0)
  const [speak, setSpeak] = useState<boolean>(() => localStorage.getItem('voice-room:speak') !== 'off')
  const [sttReady, setSttReady] = useState<boolean | null>(null)
  const [turns, setTurns] = useState<Turn[]>([])
  const audio = useRef<HTMLAudioElement | null>(null)
  const pendingSynth = useRef<{ slot: string; id: string } | null>(null)
  const waitFor = useRef<{ slot: string; before: string; sawRunning: boolean; timer: number } | null>(null)

  const sessions = hs.sessions ?? []

  useEffect(() => { localStorage.setItem('voice-room:target', target) }, [target])
  useEffect(() => { localStorage.setItem('voice-room:speak', speak ? 'on' : 'off') }, [speak])

  // Default to the newest session once the list arrives.
  useEffect(() => {
    if (!target && sessions.length) setTarget(sessions[0].key)
  }, [sessions, target])

  useEffect(() => {
    api.get<{ available?: boolean; ok?: boolean }>('/api/stt/status')
      .then((s) => setSttReady(Boolean(s?.available ?? s?.ok)))
      .catch(() => setSttReady(false))
    return () => { ptt.current?.close() }
  }, [api])

  // Input meter while recording.
  useEffect(() => {
    if (phase !== 'recording') { setLevel(0); return }
    let raf = 0
    const tick = () => { setLevel(ptt.current?.level() ?? 0); raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [phase])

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
    setPhase((cur) => (cur === 'speaking' ? 'idle' : cur))
  }, [api])

  const sayReply = useCallback(async (slot: string, text: string) => {
    const spoken = speakable(text)
    if (!speak || !spoken) { setPhase('idle'); return }
    const id = requestId()
    pendingSynth.current = { slot, id }
    setPhase('speaking')
    try {
      await api.post('/api/voice/synthesize', { text: spoken, slot, request_id: id })
    } catch (e) {
      if (pendingSynth.current?.id === id) {
        pendingSynth.current = null
        fail('Text-to-speech failed: ' + String((e as Error)?.message ?? e))
      }
    }
  }, [api, fail, speak])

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
    el.onended = () => { URL.revokeObjectURL(url); if (audio.current === el) { audio.current = null; setPhase('idle') } }
    el.play().catch(() => { setPhase('idle') })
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
        if (next.length) next[next.length - 1] = { ...next[next.length - 1], reply: fresh || '(no new reply)' }
        return next
      })
      if (fresh) await sayReply(w.slot, fresh)
      else setPhase('idle')
    } catch (e) {
      fail('Could not read the reply: ' + String((e as Error)?.message ?? e))
    }
  }, [fail, readMessages, sayReply])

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
    setTurns((prev) => [...prev.slice(-19), { heard: text, reply: '', at: Date.now() }])
    setPhase('waiting')
    waitFor.current = {
      slot,
      before,
      sawRunning: false,
      timer: window.setTimeout(() => { void finishWait() }, REPLY_TIMEOUT_MS),
    }
  }, [fail, finishWait, hs, readMessages])

  const pressStart = useCallback(async () => {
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
  }, [fail, phase, stopSpeaking, target])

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
  }, [pressStart, pressEnd])

  const current = sessions.find((s) => s.key === target)
  const busy = phase === 'transcribing' || phase === 'sending' || phase === 'waiting'

  return (
    <>
      <PageHeader title="Voice Room" subtitle="Hold Talk or the space bar, speak, release." />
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
                    onClick={() => setTarget(s.key)}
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
            <div className="flex items-center justify-between gap-3 mb-3">
              <CardTitle>{current ? current.title || current.key : 'No session picked'}</CardTitle>
              <div className="flex items-center gap-2">
                {sttReady === false && <Badge variant="warn">speech-to-text not ready</Badge>}
                <Badge variant={phase === 'error' ? 'err' : phase === 'idle' ? 'muted' : 'aim'}>{PHASE_LABEL[phase]}</Badge>
              </div>
            </div>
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
              <div className="flex items-center gap-4 text-sm">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={speak} onChange={(e) => setSpeak(e.target.checked)} />
                  Read replies aloud
                </label>
                {phase === 'speaking' && (
                  <button type="button" className="underline" onClick={stopSpeaking}>Stop</button>
                )}
              </div>
              {error && <p className="text-sm text-red-500 text-center max-w-md">{error}</p>}
            </div>
          </Card>

          <Card>
            <CardTitle>This visit</CardTitle>
            {turns.length === 0 ? (
              <p className="text-sm text-muted">What you say and what comes back shows up here.</p>
            ) : (
              <ol className="flex flex-col gap-3">
                {[...turns].reverse().map((t) => (
                  <li key={t.at} className="text-sm">
                    <p><span className="text-muted">You: </span>{t.heard}</p>
                    <p className="whitespace-pre-wrap">
                      <span className="text-muted">Reply: </span>{t.reply || '…'}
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
