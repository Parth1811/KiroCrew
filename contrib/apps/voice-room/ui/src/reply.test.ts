import { describe, expect, it } from 'vitest'
import { base64ToBytes, latestReply, messageText, speakable } from './reply'

describe('messageText', () => {
  it('reads strings and part lists', () => {
    expect(messageText('hi')).toBe('hi')
    expect(messageText([{ text: 'a' }, { type: 'image' }, { text: 'b' }])).toBe('a\nb')
    expect(messageText(null)).toBe('')
  })
})

describe('latestReply', () => {
  const msgs = [
    { role: 'user', content: 'old q' },
    { role: 'assistant', content: 'old a' },
    { role: 'user', content: 'new q' },
    { role: 'tool', content: 'x' },
    { role: 'assistant', content: 'new a' },
  ]
  it('returns the newest assistant text', () => {
    expect(latestReply(msgs)).toBe('new a')
  })
  it('ignores replies before the send point', () => {
    expect(latestReply(msgs.slice(0, 3), 2)).toBe('')
  })
})

describe('speakable', () => {
  it('strips markdown, code and urls', () => {
    const out = speakable('# Done\n- **built** the `app`\n```\ncode\n```\nSee [docs](http://x.y) or https://a.b/c')
    expect(out).toBe('Done built the app (code block omitted) See docs or a link')
  })
  it('caps long text at a sentence boundary', () => {
    const long = 'One sentence here. '.repeat(200)
    const out = speakable(long, 100)
    expect(out.length).toBeLessThan(130)
    expect(out.endsWith('The rest is on screen.')).toBe(true)
  })
})

describe('base64ToBytes', () => {
  it('decodes', () => {
    expect(Array.from(base64ToBytes('AAEC'))).toEqual([0, 1, 2])
  })
})
