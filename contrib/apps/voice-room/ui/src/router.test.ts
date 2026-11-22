import { describe, expect, it } from 'vitest'
import { matchSession, nameScore, normalize, route, STICKY_MS, type SessionLite } from './router'

const sessions: SessionLite[] = [
  { key: 'k-build', title: 'Build bot', lastActive: 300 },
  { key: 'k-docs', title: 'Docs rewrite', lastActive: 200 },
  { key: 'k-grant', title: 'Grant proposal draft', lastActive: 100 },
]

describe('normalize and names', () => {
  it('normalizes punctuation and case', () => {
    expect(normalize('  What\u2019s NEXT?! ')).toBe("what's next")
  })

  it('scores titles', () => {
    expect(nameScore('build bot', sessions[0])).toBe(1)
    expect(nameScore('the grant proposal', sessions[2])).toBe(0.9)
    expect(nameScore('grant', sessions[2])).toBe(0.9)
    expect(nameScore('docs', sessions[0])).toBe(0)
  })

  it('matches by key and picks nothing under the threshold', () => {
    expect(matchSession('k-docs', sessions)?.key).toBe('k-docs')
    expect(matchSession('weather', sessions)).toBeNull()
  })
})

describe('route', () => {
  const now = 1_000_000

  it('recognises stop', () => {
    expect(route('Stop.', sessions, { now })).toEqual({ kind: 'stop' })
    expect(route('okay be quiet please', sessions, { now })).toEqual({ kind: 'stop' })
  })

  it('recognises the three voice commands', () => {
    expect(route("What's next?", sessions, { now })).toEqual({ kind: 'tool', tool: 'voice_room_next_steps' })
    expect(route('Switch to the docs session.', sessions, { now })).toEqual({
      kind: 'tool', tool: 'voice_room_switch_session', session: 'the docs session',
    })
    expect(route('Any updates on build bot?', sessions, { now })).toEqual({
      kind: 'tool', tool: 'voice_room_updates', session: 'build bot',
    })
    expect(route('What changed?', sessions, { now })).toEqual({ kind: 'tool', tool: 'voice_room_updates', session: undefined })
  })

  it('routes a named request and strips the address', () => {
    expect(route('Tell build bot to rerun the tests', sessions, { now })).toEqual({
      kind: 'send', key: 'k-build', text: 'rerun the tests', reason: 'named',
    })
    expect(route('Grant proposal, add a budget table.', sessions, { now })).toEqual({
      kind: 'send', key: 'k-grant', text: 'add a budget table.', reason: 'named',
    })
    expect(route('ask docs rewrite whether chapter two is done', sessions, { now })).toMatchObject({
      key: 'k-docs', text: 'chapter two is done', reason: 'named',
    })
  })

  it('falls back to the last target, then the picked one, then the newest', () => {
    const text = 'make it shorter'
    expect(route(text, sessions, { now, lastTarget: { key: 'k-docs', at: now - 1000 }, picked: 'k-grant' }))
      .toMatchObject({ key: 'k-docs', reason: 'sticky' })
    expect(route(text, sessions, { now, lastTarget: { key: 'k-docs', at: now - STICKY_MS - 1 }, picked: 'k-grant' }))
      .toMatchObject({ key: 'k-grant', reason: 'picked' })
    expect(route(text, sessions, { now, lastTarget: { key: 'gone', at: now }, picked: 'gone' }))
      .toMatchObject({ key: 'k-build', reason: 'newest' })
  })

  it('an unknown name keeps the whole sentence for the current target', () => {
    expect(route('tell me what the weather is', sessions, { now, picked: 'k-docs' })).toEqual({
      kind: 'send', key: 'k-docs', text: 'tell me what the weather is', reason: 'picked',
    })
  })

  it('needs sessions to send', () => {
    expect(route('hello', [], { now })).toEqual({ kind: 'none', why: 'no sessions' })
    expect(route('  ', sessions, { now })).toEqual({ kind: 'none', why: 'empty' })
  })
})
