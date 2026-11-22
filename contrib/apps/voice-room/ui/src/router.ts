// Hands-free routing. Pure: no browser or SDK imports.
//
// Each finished utterance is one of:
//   - a stop command ("stop", "be quiet"): stop speaking, send nothing;
//   - a voice command served on the page (see tools.ts): what's next, switch
//     to a session, read updates;
//   - a message for a session. The target is the session named in the
//     utterance ("tell the build session to rerun"), else the session last
//     spoken to (within STICKY_MS), else the session picked on the page, else
//     the newest session.

export interface SessionLite {
  key: string
  title: string
  lastActive: number
  running?: boolean
  waitingForInput?: boolean
  lastMessage?: string
  messageCount?: number
  pendingTool?: string
}

export type ToolName = 'voice_room_next_steps' | 'voice_room_switch_session' | 'voice_room_updates'

export type Route =
  | { kind: 'stop' }
  | { kind: 'tool'; tool: ToolName; session?: string }
  | { kind: 'send'; key: string; text: string; reason: 'named' | 'sticky' | 'picked' | 'newest' }
  | { kind: 'none'; why: string }

export interface RouteContext {
  /** Session the last utterance went to, and when. */
  lastTarget?: { key: string; at: number }
  /** Session picked in the list on the page. */
  picked?: string
  now: number
}

/** How long the last target stays the default without being named again. */
export const STICKY_MS = 30 * 60 * 1000

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'to', 'of', 'on', 'in', 'for', 'and', 'my', 'session', 'chat', 'please', 'with', 'one',
])

/** Lowercase, apostrophes kept, other punctuation to spaces, single spaces. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function tokens(text: string): string[] {
  return normalize(text)
    .replace(/'/g, '')
    .split(' ')
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t))
}

/** 0..1, how well a spoken name fits a session title or key. */
export function nameScore(spoken: string, s: SessionLite): number {
  const name = normalize(spoken).replace(/^(?:the )/, '').replace(/ (?:session|chat)$/, '')
  if (!name) return 0
  const title = normalize(s.title)
  if (name === title || name === normalize(s.key)) return 1
  if (title && (title.includes(name) || (name.length >= 4 && name.includes(title)))) return 0.9
  const want = tokens(name)
  if (!want.length) return 0
  const have = new Set([...tokens(s.title), ...tokens(s.key)])
  let hit = 0
  for (const w of want) {
    if (have.has(w) || [...have].some((h) => h.length >= 4 && w.length >= 4 && (h.startsWith(w) || w.startsWith(h)))) hit++
  }
  return hit / want.length
}

/** Best session for a spoken name, or null under the threshold. Ties go to the most recent. */
export function matchSession(spoken: string, sessions: readonly SessionLite[], threshold = 0.6): SessionLite | null {
  let best: SessionLite | null = null
  let bestScore = 0
  for (const s of sessions) {
    const sc = nameScore(spoken, s)
    if (sc > bestScore || (sc === bestScore && best && sc > 0 && s.lastActive > best.lastActive)) {
      best = s
      bestScore = sc
    }
  }
  return bestScore >= threshold ? best : null
}

const STOP_RE = /^(?:ok |okay )?(?:stop|cancel|quiet|be quiet|hush|enough|never ?mind|shut up)(?: it| that| talking| now| please)*$/
const SWITCH_RE = /^(?:ok |okay |please )?(?:switch|change|go|move|jump|talk|speak)(?: over| back)? to (.+)$/
const NEXT_RE = /^(?:so |ok |okay )?(?:(?:what's|whats|what is) next|(?:read |give me |list |what are )?(?:the |my )?next steps|what needs me|(?:is )?anything waiting(?: for me)?|what's waiting|whats waiting)$/
const UPDATE_RE = /^(?:ok |okay )?(?:(?:any|get|give me|read|read me)(?: the)? updates?|updates?|what(?:'s| has)? changed|whats changed|what's new|whats new)(?: (?:on|from|for|in|with) (.+))?$/

/** Name-addressed forms: "tell X to ...", "ask X ...", "X, ...", "hey X ...". Returns [name, body] pairs to try. */
function addressed(raw: string): Array<[string, string]> {
  const out: Array<[string, string]> = []
  const t = raw.trim()
  const comma = /^(?:hey |ok |okay )?([^,]{2,48}),\s*(.+)$/i.exec(t)
  if (comma) out.push([comma[1], comma[2]])
  const n = normalize(t)
  const verb = /^(?:hey |ok |okay )?(?:tell|ask|message|send to|for) (.+?) (?:to |that |whether |if |about )?(.+)$/.exec(n)
  if (verb) {
    // Try every split point so a multi-word title can be found.
    const words = verb[1].split(' ').concat(verb[2].split(' '))
    for (let i = 1; i < Math.min(words.length, 7); i++) {
      const rest = words.slice(i).join(' ').replace(/^(?:to|that|whether|if|about) /, '')
      if (rest) out.push([words.slice(0, i).join(' '), rest])
    }
  }
  return out
}

export function route(raw: string, sessions: readonly SessionLite[], ctx: RouteContext): Route {
  const n = normalize(raw)
  if (!n) return { kind: 'none', why: 'empty' }
  if (STOP_RE.test(n)) return { kind: 'stop' }
  const sw = SWITCH_RE.exec(n)
  if (sw) return { kind: 'tool', tool: 'voice_room_switch_session', session: sw[1] }
  if (NEXT_RE.test(n)) return { kind: 'tool', tool: 'voice_room_next_steps' }
  const up = UPDATE_RE.exec(n)
  if (up) return { kind: 'tool', tool: 'voice_room_updates', session: up[1] }

  if (!sessions.length) return { kind: 'none', why: 'no sessions' }

  // Prefer the longest name that matches a session, so "tell build bot ..." beats "tell build ...".
  let named: { s: SessionLite; body: string; score: number; len: number } | null = null
  for (const [name, body] of addressed(raw)) {
    const s = matchSession(name, sessions)
    if (!s) continue
    const score = nameScore(name, s)
    const len = name.length
    if (!named || score > named.score || (score === named.score && len > named.len)) named = { s, body, score, len }
  }
  if (named && named.body.trim()) return { kind: 'send', key: named.s.key, text: named.body.trim(), reason: 'named' }

  const has = (k?: string) => !!k && sessions.some((s) => s.key === k)
  if (ctx.lastTarget && has(ctx.lastTarget.key) && ctx.now - ctx.lastTarget.at <= STICKY_MS) {
    return { kind: 'send', key: ctx.lastTarget.key, text: raw.trim(), reason: 'sticky' }
  }
  if (has(ctx.picked)) return { kind: 'send', key: ctx.picked!, text: raw.trim(), reason: 'picked' }
  const newest = [...sessions].sort((a, b) => b.lastActive - a.lastActive)[0]
  return { kind: 'send', key: newest.key, text: raw.trim(), reason: 'newest' }
}
