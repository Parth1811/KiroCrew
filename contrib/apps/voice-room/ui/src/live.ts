// Always-listening capture for hands-free mode.
//
// Opens the microphone once, turns it into 16 kHz mono 16-bit PCM in 100 ms
// batches, and streams it to the gateway's `/api/ws/stt`. The gateway's local
// recogniser runs its own voice detector and sends `partial` and `final` text
// frames. A session there has a duration cap, so when the socket closes while
// the page is still listening it reconnects after a short backoff. Audio read
// while the socket is not ready is kept in a short buffer and sent on `ready`.

export type ListenState = 'off' | 'connecting' | 'preparing' | 'listening' | 'reconnecting' | 'error'

export interface SttFrame {
  type: 'ready' | 'partial' | 'final' | 'endpoint' | 'status' | 'error' | 'other'
  text: string
  code: string
  message: string
  complete: boolean
  stage: string
}

/** Parse one JSON text frame from `/api/ws/stt`. Unknown or broken frames read as `other`. */
export function parseFrame(raw: unknown): SttFrame {
  const empty: SttFrame = { type: 'other', text: '', code: '', message: '', complete: false, stage: '' }
  if (typeof raw !== 'string') return empty
  let msg: Record<string, unknown>
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return empty
    msg = parsed as Record<string, unknown>
  } catch {
    return empty
  }
  const known = ['ready', 'partial', 'final', 'endpoint', 'status', 'error'] as const
  const type = known.find((k) => k === msg.type) ?? 'other'
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  return {
    type,
    text: str(msg.text),
    code: str(msg.code),
    message: str(msg.message),
    complete: msg.complete === true,
    stage: str(msg.stage),
  }
}

/** Error codes after which reconnecting cannot help (configuration, not transport). */
const FATAL_CODES = new Set([
  'stt_streaming_disabled', 'stt_extra_missing', 'stt_no_wheel_for_platform', 'stt_import_failed',
  'stt_unsupported_cpu', 'stt_consent_required',
])

export function isFatalCode(code: string, message = ''): boolean {
  if (FATAL_CODES.has(code)) return true
  return /not enabled|not installed/i.test(message)
}

/** Reconnect delay for the n-th consecutive failure (0-based): 1 s, 2 s, 4 s, then 10 s. */
export function backoffMs(attempt: number): number {
  return Math.min(10_000, 1000 * 2 ** Math.max(0, attempt))
}

// A small PCM capture processor, loaded from a Blob URL if the gateway's own
// worklet asset cannot be loaded. Averages input samples into 16 kHz bins.
const WORKLET_NAME = 'voice-room-pcm'
const WORKLET_SOURCE = `
class VoiceRoomPcm extends AudioWorkletProcessor {
  constructor () {
    super()
    this.step = sampleRate / 16000
    this.acc = 0
    this.n = 0
    this.pos = 0
    this.out = new Int16Array(1600)
    this.len = 0
  }
  process (inputs) {
    const ch = inputs[0] && inputs[0][0]
    if (!ch) return true
    for (let i = 0; i < ch.length; i++) {
      this.acc += ch[i]
      this.n++
      this.pos += 1
      if (this.pos >= this.step) {
        this.pos -= this.step
        const v = Math.max(-1, Math.min(1, this.acc / this.n))
        this.out[this.len++] = v < 0 ? v * 0x8000 : v * 0x7fff
        this.acc = 0
        this.n = 0
        if (this.len === this.out.length) {
          const buf = this.out.slice(0).buffer
          this.port.postMessage(buf, [buf])
          this.len = 0
        }
      }
    }
    return true
  }
}
registerProcessor('${WORKLET_NAME}', VoiceRoomPcm)
`

export interface ListenerEvents {
  onState(state: ListenState, detail?: string): void
  onPartial(text: string): void
  onFinal(text: string): void
  onEndpoint(): void
}

/** Max audio kept while the socket is not ready: 5 s at 16 kHz, 16-bit. */
const MAX_PENDING_BYTES = 5 * 16000 * 2

export class LiveListener {
  private stream: MediaStream | null = null
  private ctx: AudioContext | null = null
  private node: AudioWorkletNode | null = null
  private analyser: AnalyserNode | null = null
  private ws: WebSocket | null = null
  private ready = false
  private pending: ArrayBuffer[] = []
  private pendingBytes = 0
  private running = false
  private failures = 0
  private retryTimer = 0
  private muted = false

  constructor(private readonly ev: ListenerEvents, private readonly url = LiveListener.defaultUrl()) {}

  static defaultUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    return `${proto}//${window.location.host}/api/ws/stt`
  }

  get active(): boolean {
    return this.running
  }

  /** Mute sends silence, so the recogniser keeps the session open. */
  setMuted(m: boolean): void {
    this.muted = m
  }

  /** 0..1 input level for a meter. */
  level(): number {
    if (!this.analyser) return 0
    const buf = new Uint8Array(this.analyser.fftSize)
    this.analyser.getByteTimeDomainData(buf)
    let peak = 0
    for (const v of buf) peak = Math.max(peak, Math.abs(v - 128))
    return Math.min(1, peak / 100)
  }

  async start(): Promise<void> {
    if (this.running) return
    this.running = true
    this.failures = 0
    this.ev.onState('connecting')
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      })
      this.ctx = new AudioContext()
      await this.loadWorklet(this.ctx)
      if (this.ctx.state === 'suspended') await this.ctx.resume()
      const src = this.ctx.createMediaStreamSource(this.stream)
      this.analyser = this.ctx.createAnalyser()
      this.analyser.fftSize = 512
      src.connect(this.analyser)
      this.node = new AudioWorkletNode(this.ctx, this.workletName)
      this.node.port.onmessage = (e) => this.onPcm(e.data)
      src.connect(this.node)
      this.node.connect(this.ctx.destination)
    } catch (e) {
      this.stop()
      this.ev.onState('error', 'Microphone unavailable: ' + String((e as Error)?.message ?? e))
      return
    }
    this.connect()
  }

  stop(): void {
    this.running = false
    window.clearTimeout(this.retryTimer)
    try { this.ws?.send(JSON.stringify({ type: 'stop' })) } catch { /* closing */ }
    try { this.ws?.close() } catch { /* closed */ }
    this.ws = null
    this.ready = false
    this.pending = []
    this.pendingBytes = 0
    if (this.node) this.node.port.onmessage = null
    try { this.node?.disconnect() } catch { /* detached */ }
    this.node = null
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    this.ctx?.close().catch(() => {})
    this.ctx = null
    this.analyser = null
    this.ev.onState('off')
  }

  private workletName = 'pcm-worklet'

  private async loadWorklet(ctx: AudioContext): Promise<void> {
    // The gateway serves a 16 kHz capture worklet for its own dictation. Use it
    // when it loads; otherwise fall back to the small one above.
    try {
      await ctx.audioWorklet.addModule('/pcm-worklet.js')
      this.workletName = 'pcm-worklet'
      return
    } catch { /* fall through */ }
    const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }))
    try {
      await ctx.audioWorklet.addModule(url)
      this.workletName = WORKLET_NAME
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  private onPcm(data: unknown): void {
    if (!(data instanceof ArrayBuffer)) return
    const chunk = this.muted ? new ArrayBuffer(data.byteLength) : data
    const ws = this.ws
    if (ws && this.ready && ws.readyState === WebSocket.OPEN) {
      try { ws.send(chunk) } catch { /* closing */ }
      return
    }
    this.pending.push(chunk)
    this.pendingBytes += chunk.byteLength
    while (this.pendingBytes > MAX_PENDING_BYTES && this.pending.length) {
      this.pendingBytes -= this.pending.shift()!.byteLength
    }
  }

  private connect(): void {
    if (!this.running) return
    const ws = new WebSocket(this.url)
    ws.binaryType = 'arraybuffer'
    this.ws = ws
    this.ready = false
    let fatal = ''
    ws.onmessage = (e) => {
      if (this.ws !== ws) return
      const f = parseFrame(e.data)
      switch (f.type) {
        case 'ready':
          this.ready = true
          this.failures = 0
          for (const c of this.pending) { try { ws.send(c) } catch { /* closing */ } }
          this.pending = []
          this.pendingBytes = 0
          this.ev.onState('listening')
          break
        case 'status':
          if (f.stage === 'downloading' || f.stage === 'preparing') this.ev.onState('preparing', f.stage)
          break
        case 'partial':
          this.ev.onPartial(f.text)
          break
        case 'final':
          this.ev.onFinal(f.text)
          break
        case 'endpoint':
          if (f.complete) this.ev.onEndpoint()
          break
        case 'error':
          if (isFatalCode(f.code, f.message)) fatal = f.message || f.code
          break
      }
    }
    ws.onclose = () => {
      if (this.ws !== ws) return
      this.ws = null
      this.ready = false
      if (!this.running) return
      if (fatal) {
        this.stop()
        this.ev.onState('error', 'Speech-to-text refused the stream: ' + fatal)
        return
      }
      const delay = backoffMs(this.failures++)
      this.ev.onState('reconnecting')
      this.retryTimer = window.setTimeout(() => this.connect(), delay)
    }
  }
}
