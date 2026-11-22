// Pure helpers for Voice Room. No browser or SDK imports, so they test in plain node.

export interface SlotMessage {
  role?: string
  content?: unknown
}

/** Text of a message body. Bodies are a string or a list of parts with `text`. */
export function messageText(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((part) => (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string'
        ? (part as { text: string }).text
        : ''))
      .filter(Boolean)
      .join('\n')
  }
  return ''
}

/** The newest assistant message after the `afterCount`-th message, or ''. */
export function latestReply(messages: readonly SlotMessage[], afterCount = 0): string {
  for (let i = messages.length - 1; i >= Math.max(0, afterCount); i--) {
    const m = messages[i]
    if ((m.role ?? 'assistant') === 'assistant') {
      const text = messageText(m.content).trim()
      if (text) return text
    }
  }
  return ''
}

/** Turn markdown into something worth hearing: drop code, links to labels, no markup. */
export function speakable(markdown: string, maxChars = 1200): string {
  let t = markdown
  t = t.replace(/```[\s\S]*?```/g, ' (code block omitted) ')
  t = t.replace(/`([^`]+)`/g, '$1')
  t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, '')
  t = t.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  t = t.replace(/^\s{0,3}#{1,6}\s+/gm, '')
  t = t.replace(/^\s*[-*+]\s+/gm, '')
  t = t.replace(/^\s*\|.*\|\s*$/gm, '')
  t = t.replace(/[*_~>]+/g, '')
  t = t.replace(/https?:\/\/\S+/g, 'a link')
  t = t.replace(/\s+/g, ' ').trim()
  if (t.length > maxChars) {
    const cut = t.slice(0, maxChars)
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '))
    t = (end > maxChars / 2 ? cut.slice(0, end + 1) : cut) + ' The rest is on screen.'
  }
  return t
}

/** A fresh id for one synthesis request. */
export function requestId(): string {
  return 'vr-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)
}

/** Base64 to a playable object URL source. */
export function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64)
  const out = new Uint8Array(new ArrayBuffer(bin.length))
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}
