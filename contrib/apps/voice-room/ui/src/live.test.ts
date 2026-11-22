import { describe, expect, it } from 'vitest'
import { isNoise, UtteranceAssembler } from './utterance'
import { backoffMs, isFatalCode, parseFrame } from './live'

describe('UtteranceAssembler', () => {
  const opts = { gapMs: 1000, stalePartialMs: 3000 }

  it('joins finals and commits after the quiet gap', () => {
    const u = new UtteranceAssembler(opts)
    u.partialText('tell the build', 0)
    u.finalText('Tell the build session', 500)
    u.partialText('to rerun', 900)
    u.finalText('to rerun the tests.', 1400)
    expect(u.tick(2000)).toBeNull()
    expect(u.tick(2400)).toBe('Tell the build session to rerun the tests.')
    expect(u.pending).toBe(false)
  })

  it('waits while a fresh partial is pending', () => {
    const u = new UtteranceAssembler(opts)
    u.finalText('first part', 0)
    u.partialText('second', 100)
    expect(u.tick(1500)).toBeNull()
    // The partial stopped changing long ago, so the quiet gap wins.
    expect(u.tick(3200)).toBe('first part')
  })

  it('flushes a pending partial on endpoint', () => {
    const u = new UtteranceAssembler(opts)
    u.finalText('hello', 0)
    u.partialText('there', 10)
    expect(u.flush()).toBe('hello there')
    expect(u.flush()).toBeNull()
  })

  it('drops recogniser filler', () => {
    const u = new UtteranceAssembler(opts)
    u.finalText('[BLANK_AUDIO]', 0)
    u.finalText('Thank you.', 10)
    expect(u.tick(5000)).toBeNull()
    expect(isNoise('(wind blowing)')).toBe(true)
    expect(isNoise('what is next')).toBe(false)
  })

  it('caption shows finals and the live partial', () => {
    const u = new UtteranceAssembler(opts)
    u.finalText('one', 0)
    u.partialText('two', 1)
    expect(u.caption).toBe('one two')
  })
})

describe('stt frames', () => {
  it('parses known frames and tolerates junk', () => {
    expect(parseFrame('{"type":"final","text":"hi"}')).toMatchObject({ type: 'final', text: 'hi' })
    expect(parseFrame('{"type":"endpoint","complete":true}').complete).toBe(true)
    expect(parseFrame('{"type":"status","stage":"downloading"}').stage).toBe('downloading')
    expect(parseFrame('{"type":"weird"}').type).toBe('other')
    expect(parseFrame('not json').type).toBe('other')
    expect(parseFrame(new ArrayBuffer(2)).type).toBe('other')
    expect(parseFrame('null').type).toBe('other')
  })

  it('knows which errors are worth a reconnect', () => {
    expect(isFatalCode('stt_streaming_disabled')).toBe(true)
    expect(isFatalCode('stt_extra_missing')).toBe(true)
    expect(isFatalCode('stt_session_failed')).toBe(false)
    expect(isFatalCode('', 'streaming STT is not enabled')).toBe(true)
    expect(isFatalCode('stt_max_duration_exceeded')).toBe(false)
  })

  it('backs off and caps', () => {
    expect([0, 1, 2, 3, 4, 9].map(backoffMs)).toEqual([1000, 2000, 4000, 8000, 10000, 10000])
  })
})
