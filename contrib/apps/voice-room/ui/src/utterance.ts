// Hands-free utterance assembly. Pure, clock injected, so it tests in plain node.
//
// The streaming recogniser sends `partial` frames while someone speaks and a
// `final` frame each time its own voice detector decides a phrase ended. One
// spoken request can span several finals (a breath mid-sentence), so finals are
// collected until the room has been quiet for `gapMs` with no partial pending.
// An `endpoint` frame, when the gateway has semantic endpointing on, commits at
// once.

export interface UtteranceOptions {
  /** Quiet time after the last final before the request counts as finished. */
  gapMs: number
  /** A partial that stops changing for this long is treated as quiet too. */
  stalePartialMs: number
}

export const DEFAULT_UTTERANCE: UtteranceOptions = { gapMs: 1100, stalePartialMs: 4000 }

/** Recogniser filler that is not speech. Whisper emits these on silence or noise. */
const NOISE = /^(?:\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|thanks for watching\.?|thank you\.?|you|\.+|uh+|um+|hmm+|mm+)$/i

export function isNoise(text: string): boolean {
  const t = text.trim()
  if (t.length < 2) return true
  return NOISE.test(t)
}

export class UtteranceAssembler {
  private finals: string[] = []
  private partial = ''
  private lastActivity = 0
  private partialSince = 0

  constructor(private readonly opts: UtteranceOptions = DEFAULT_UTTERANCE) {}

  /** True while something has been heard and not yet committed. */
  get pending(): boolean {
    return this.finals.length > 0 || this.partial.length > 0
  }

  /** Everything heard so far in this utterance, for a live caption. */
  get caption(): string {
    return [...this.finals, this.partial].filter(Boolean).join(' ')
  }

  partialText(text: string, now: number): void {
    const t = text.trim()
    if (t !== this.partial) this.partialSince = now
    this.partial = t
    this.lastActivity = now
  }

  finalText(text: string, now: number): void {
    const t = text.trim()
    if (t && !isNoise(t)) this.finals.push(t)
    this.partial = ''
    this.lastActivity = now
  }

  /** Called on a timer. Returns the finished utterance, or null. */
  tick(now: number): string | null {
    if (!this.finals.length) return null
    const quiet = now - this.lastActivity >= this.opts.gapMs
    const stale = this.partial !== '' && now - this.partialSince >= this.opts.stalePartialMs
    if (quiet && (this.partial === '' || stale)) return this.take()
    return null
  }

  /** Commit now (an `endpoint` frame, or the socket closing). */
  flush(): string | null {
    if (this.partial && !isNoise(this.partial)) this.finals.push(this.partial)
    this.partial = ''
    return this.finals.length ? this.take() : null
  }

  reset(): void {
    this.finals = []
    this.partial = ''
  }

  private take(): string | null {
    const text = this.finals.join(' ').replace(/\s+/g, ' ').trim()
    this.finals = []
    this.partial = ''
    return text && !isNoise(text) ? text : null
  }
}
