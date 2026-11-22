// Voice commands served on the page, named with the app's tool prefix so a later
// backend can expose the same three as agent tools. Pure: callers pass in the
// session list, a session's messages and what the person has already heard.

import { matchSession, type SessionLite } from './router'
import { latestReply, speakable, type SlotMessage } from './reply'

export interface ToolAnswer {
  /** What gets spoken. */
  say: string
  /** For voice_room_switch_session: the new target. */
  target?: string
}

function firstSentence(text: string, max = 160): string {
  const t = speakable(text, 2000)
  const m = /^(.{12,}?[.!?])(?:\s|$)/.exec(t)
  const s = m ? m[1] : t
  return s.length > max ? s.slice(0, max).replace(/\s+\S*$/, '') + '...' : s
}

function label(s: SessionLite): string {
  return s.title || s.key
}

/** voice_room_next_steps: what is waiting on the person, then what is still working. */
export function voiceRoomNextSteps(sessions: readonly SessionLite[], limit = 5): ToolAnswer {
  const byRecent = [...sessions].sort((a, b) => b.lastActive - a.lastActive)
  const lines: string[] = []
  for (const s of byRecent) {
    if (s.pendingTool) lines.push(`${label(s)} wants approval to run ${s.pendingTool}.`)
    else if (s.waitingForInput) lines.push(`${label(s)} is waiting for you${s.lastMessage ? ': ' + firstSentence(s.lastMessage) : '.'}`)
  }
  const working = byRecent.filter((s) => s.running && !s.waitingForInput && !s.pendingTool)
  if (working.length) {
    const names = working.slice(0, 3).map(label)
    const more = working.length > 3 ? ` and ${working.length - 3} more` : ''
    lines.push(`${names.join(', ')}${more} ${working.length === 1 ? 'is' : 'are'} still working.`)
  }
  if (!lines.length) return { say: 'Nothing is waiting for you, and no session is working right now.' }
  const shown = lines.slice(0, limit)
  const rest = lines.length - shown.length
  return { say: shown.join(' ') + (rest > 0 ? ` ${rest} more on screen.` : '') }
}

/** voice_room_switch_session: make a named session the target. */
export function voiceRoomSwitchSession(name: string, sessions: readonly SessionLite[]): ToolAnswer {
  const s = matchSession(name, sessions, 0.5)
  if (!s) return { say: `I could not find a session called ${name.trim()}.` }
  return { say: `Now talking to ${label(s)}.`, target: s.key }
}

/**
 * voice_room_updates. With a session: its newest reply, if it arrived after the
 * person last heard from it (`heard` holds message counts). Without one: which
 * sessions have something new.
 */
export function voiceRoomUpdates(
  sessions: readonly SessionLite[],
  heard: Readonly<Record<string, number>>,
  session?: SessionLite | null,
  messages?: readonly SlotMessage[],
): ToolAnswer {
  if (session) {
    const seen = heard[session.key] ?? 0
    const count = session.messageCount ?? messages?.length ?? 0
    if (count <= seen) return { say: `Nothing new in ${label(session)} since you last heard from it.` }
    const reply = messages ? latestReply(messages) : ''
    if (!reply) return { say: `${label(session)} has ${count - seen} new messages, but no reply to read yet.` }
    return { say: `${label(session)} says: ${speakable(reply, 600)}` }
  }
  const changed = [...sessions]
    .filter((s) => (s.messageCount ?? 0) > (heard[s.key] ?? 0))
    .sort((a, b) => b.lastActive - a.lastActive)
  if (!changed.length) return { say: 'No session has anything new since you last checked.' }
  const names = changed.slice(0, 4).map(label)
  const more = changed.length > 4 ? ` and ${changed.length - 4} more` : ''
  return { say: `New activity in ${names.join(', ')}${more}. Say updates on, then a name, to hear one.` }
}
