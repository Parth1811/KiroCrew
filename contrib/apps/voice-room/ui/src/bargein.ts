// Barge-in and echo guard. Pure.
//
// While a reply is playing the microphone stays open, so the person can cut it
// off by speaking. The browser's echo cancellation removes most of the reply
// from the input, but not all of it on laptop speakers, so a transcript that is
// mostly words from the reply being spoken is treated as the reply's echo and
// neither stops playback nor gets routed.

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9' ]+/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/'/g, ''))
    .filter((w) => w.length > 1)
}

/** Share (0..1) of the heard words that also occur in the spoken text. */
export function overlap(heard: string, spoken: string): number {
  const h = words(heard)
  if (!h.length) return 0
  const s = new Set(words(spoken))
  return h.filter((w) => s.has(w)).length / h.length
}

/** True when `heard` is most likely the speaker output picked up again. */
export function isEcho(heard: string, spoken: string, threshold = 0.7): boolean {
  if (!spoken) return false
  const h = words(heard)
  // One or two words can match by chance ("the", "it"); need some substance.
  if (h.length < 2) return h.length === 1 && overlap(heard, spoken) === 1 && !BARGE_WORDS.has(h[0])
  return overlap(heard, spoken) >= threshold
}

/** Single words that stop playback even though they are short. */
const BARGE_WORDS = new Set(['stop', 'wait', 'cancel', 'quiet', 'hold', 'pause', 'enough'])

/**
 * Whether a live partial transcript should stop the reply that is playing.
 * Two or more words that are not echo, or one stop word.
 */
export function shouldBargeIn(partial: string, speaking: boolean, spoken: string): boolean {
  if (!speaking) return false
  const w = words(partial)
  if (!w.length) return false
  if (w.length === 1) return BARGE_WORDS.has(w[0])
  return !isEcho(partial, spoken)
}
