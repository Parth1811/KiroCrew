// Push-to-talk capture with MediaRecorder. One clip per press.

export interface Clip {
  blob: Blob
  filename: string
  ms: number
}

function pickMime(): { mime: string; ext: string } {
  const options: Array<[string, string]> = [
    ['audio/webm;codecs=opus', '.webm'],
    ['audio/webm', '.webm'],
    ['audio/ogg;codecs=opus', '.ogg'],
    ['audio/mp4', '.mp4'],
  ]
  for (const [mime, ext] of options) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) return { mime, ext }
  }
  return { mime: '', ext: '.webm' }
}

export class PushToTalk {
  private stream: MediaStream | null = null
  private rec: MediaRecorder | null = null
  private chunks: Blob[] = []
  private started = 0
  private analyser: AnalyserNode | null = null
  private ctx: AudioContext | null = null

  /** Ask for the mic once; later presses reuse the stream. */
  async open(): Promise<void> {
    if (this.stream) return
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    try {
      this.ctx = new AudioContext()
      const src = this.ctx.createMediaStreamSource(this.stream)
      this.analyser = this.ctx.createAnalyser()
      this.analyser.fftSize = 512
      src.connect(this.analyser)
    } catch {
      this.analyser = null
    }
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

  get recording(): boolean {
    return this.rec?.state === 'recording'
  }

  start(): void {
    if (!this.stream || this.recording) return
    const { mime } = pickMime()
    this.chunks = []
    this.rec = mime ? new MediaRecorder(this.stream, { mimeType: mime }) : new MediaRecorder(this.stream)
    this.rec.ondataavailable = (e) => { if (e.data.size) this.chunks.push(e.data) }
    this.started = performance.now()
    this.rec.start()
  }

  stop(): Promise<Clip | null> {
    const rec = this.rec
    if (!rec || rec.state !== 'recording') return Promise.resolve(null)
    const { ext } = pickMime()
    return new Promise((resolve) => {
      rec.onstop = () => {
        const ms = performance.now() - this.started
        const blob = new Blob(this.chunks, { type: rec.mimeType || 'audio/webm' })
        resolve(blob.size ? { blob, filename: 'recording' + ext, ms } : null)
      }
      rec.stop()
    })
  }

  close(): void {
    this.stream?.getTracks().forEach((t) => t.stop())
    this.ctx?.close().catch(() => {})
    this.stream = null
    this.ctx = null
    this.analyser = null
  }
}
