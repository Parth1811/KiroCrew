import { describe, expect, it } from 'vitest'
import { ageLabel, filterArtifacts, groupArtifacts, kindsOf, tileMode, type ArtifactRecord } from './group'

const items: ArtifactRecord[] = [
  { slug: 'a', name: 'Alpha chart', kind: 'html', updated_at: '2026-11-20T10:00:00Z', session_key: 's1', session_title: 'Research', folder_id: 'f1' },
  { slug: 'b', name: 'Beta notes', kind: 'markdown', updated_at: '2026-11-21T09:00:00Z', session_key: 's2', session_title: 'Planning', tags: ['plan'] },
  { slug: 'c', name: 'Gamma photo', kind: 'image', updated_at: '2026-11-21T12:00:00Z', session_key: 's1', session_title: 'Research', folder_id: 'f1' },
  { slug: 'd', name: 'Loose', kind: 'json', created_at: '2026-11-19T08:00:00Z' },
]

describe('tileMode', () => {
  it('maps kinds to preview modes', () => {
    expect(tileMode('image')).toBe('image')
    expect(tileMode('html')).toBe('frame')
    expect(tileMode('svg')).toBe('frame')
    expect(tileMode(undefined)).toBe('frame')
    expect(tileMode('markdown')).toBe('text')
    expect(tileMode('canvas')).toBe('icon')
  })
})

describe('filterArtifacts', () => {
  it('filters by kind and query over name, tags and session title', () => {
    expect(filterArtifacts(items, { kind: 'html' }).map((a) => a.slug)).toEqual(['a'])
    expect(filterArtifacts(items, { query: 'PLAN' }).map((a) => a.slug)).toEqual(['b'])
    expect(filterArtifacts(items, { query: 'research' }).map((a) => a.slug)).toEqual(['a', 'c'])
    expect(filterArtifacts(items, {}).length).toBe(4)
  })
})

describe('groupArtifacts', () => {
  it('groups by session, newest group first, no-session last', () => {
    const g = groupArtifacts(items, 'session')
    expect(g.map((x) => x.label)).toEqual(['Research', 'Planning', 'No session'])
    expect(g[0].items.map((a) => a.slug)).toEqual(['c', 'a'])
  })

  it('groups by folder using the folder path', () => {
    const g = groupArtifacts(items, 'folder', [{ id: 'f1', name: 'Charts', path: [{ id: 'r', name: 'Work' }, { id: 'f1', name: 'Charts' }] }])
    expect(g.map((x) => x.label)).toEqual(['Work / Charts', 'Unfiled'])
  })

  it('groups by day, newest day first', () => {
    const g = groupArtifacts(items, 'day')
    expect(g.map((x) => x.items.length)).toEqual([2, 1, 1])
    expect(g[0].key > g[1].key).toBe(true)
  })
})

describe('kindsOf and ageLabel', () => {
  it('lists distinct kinds', () => {
    expect(kindsOf(items)).toEqual(['html', 'image', 'json', 'markdown'])
  })
  it('formats ages', () => {
    const now = Date.parse('2026-11-22T12:00:00Z')
    expect(ageLabel('2026-11-22T11:59:30Z', now)).toBe('now')
    expect(ageLabel('2026-11-22T11:00:00Z', now)).toBe('1h')
    expect(ageLabel('2026-11-20T12:00:00Z', now)).toBe('2d')
    expect(ageLabel('', now)).toBe('')
  })
})
