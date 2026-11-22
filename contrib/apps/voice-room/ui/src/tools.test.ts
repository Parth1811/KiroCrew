import { describe, expect, it } from 'vitest'
import { voiceRoomNextSteps, voiceRoomSwitchSession, voiceRoomUpdates } from './tools'
import { isEcho, overlap, shouldBargeIn } from './bargein'
import type { SessionLite } from './router'

const base: SessionLite[] = [
  { key: 'a', title: 'Build bot', lastActive: 30, running: true, messageCount: 10 },
  { key: 'b', title: 'Docs rewrite', lastActive: 20, waitingForInput: true, lastMessage: 'Should chapter two keep the diagram? It is large.', messageCount: 4 },
  { key: 'c', title: 'Grant draft', lastActive: 10, pendingTool: 'shell', messageCount: 7 },
]

describe('voice_room_next_steps', () => {
  it('lists waiting sessions first, then working ones', () => {
    const say = voiceRoomNextSteps(base).say
    expect(say).toBe(
      'Docs rewrite is waiting for you: Should chapter two keep the diagram? ' +
      'Grant draft wants approval to run shell. Build bot is still working.',
    )
  })

  it('says when nothing is waiting', () => {
    expect(voiceRoomNextSteps([{ key: 'x', title: 'Idle', lastActive: 1 }]).say).toMatch(/^Nothing is waiting/)
  })

  it('caps the list', () => {
    expect(voiceRoomNextSteps(base, 1).say).toMatch(/2 more on screen\.$/)
  })
})

describe('voice_room_switch_session', () => {
  it('switches to a matching session', () => {
    expect(voiceRoomSwitchSession('the docs', base)).toEqual({ say: 'Now talking to Docs rewrite.', target: 'b' })
  })
  it('says when there is no match', () => {
    expect(voiceRoomSwitchSession('weather', base).target).toBeUndefined()
  })
})

describe('voice_room_updates', () => {
  const msgs = [{ role: 'user', content: 'go' }, { role: 'assistant', content: 'Build **passed** on the second try.' }]

  it('reads the newest reply for a session with something new', () => {
    expect(voiceRoomUpdates(base, { a: 8 }, base[0], msgs).say).toBe('Build bot says: Build passed on the second try.')
  })

  it('says nothing new when the person has heard it', () => {
    expect(voiceRoomUpdates(base, { a: 10 }, base[0], msgs).say).toBe('Nothing new in Build bot since you last heard from it.')
  })

  it('lists changed sessions without a name', () => {
    expect(voiceRoomUpdates(base, { a: 10, b: 4 }).say).toMatch(/^New activity in Grant draft\./)
    expect(voiceRoomUpdates(base, { a: 10, b: 4, c: 7 }).say).toMatch(/^No session/)
  })
})

describe('barge-in and echo', () => {
  const spoken = 'Build passed on the second try and the report is on screen'

  it('measures overlap', () => {
    expect(overlap('the second try', spoken)).toBe(1)
    expect(overlap('rerun deploy', spoken)).toBe(0)
  })

  it('treats replayed reply words as echo', () => {
    expect(isEcho('passed on the second try', spoken)).toBe(true)
    expect(isEcho('no wait rerun the deploy', spoken)).toBe(false)
    expect(isEcho('anything', '')).toBe(false)
  })

  it('barges in on real speech or a stop word, not on echo', () => {
    expect(shouldBargeIn('hold on a second', true, spoken)).toBe(true)
    expect(shouldBargeIn('stop', true, spoken)).toBe(true)
    expect(shouldBargeIn('report', true, spoken)).toBe(false)
    expect(shouldBargeIn('the report is on screen', true, spoken)).toBe(false)
    expect(shouldBargeIn('hold on a second', false, spoken)).toBe(false)
  })
})
