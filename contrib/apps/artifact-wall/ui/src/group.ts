/**
 * Pure helpers for the artifact wall: filtering, grouping and tile choice.
 * No React and no network, so they can be unit tested.
 */

export interface ArtifactRecord {
  slug: string
  name: string
  kind?: string
  tags?: string[]
  created_at?: string
  updated_at?: string
  session_key?: string
  session_title?: string
  folder_id?: string
  snippet?: string
  pinned?: boolean
  description?: string
}

export interface Folder {
  id: string
  name: string
  path?: string | { id: string; name: string }[]
}

export type GroupMode = 'session' | 'folder' | 'day'

export interface Group {
  key: string
  label: string
  items: ArtifactRecord[]
  newest: string
}

/** How a tile renders its preview. */
export type TileMode = 'image' | 'frame' | 'text' | 'icon'

const FRAME_KINDS = new Set(['html', 'widget', 'svg'])
const TEXT_KINDS = new Set(['markdown', 'text', 'json'])

export function tileMode(kind: string | undefined): TileMode {
  const k = (kind || 'widget').toLowerCase()
  if (k === 'image') return 'image'
  if (FRAME_KINDS.has(k)) return 'frame'
  if (TEXT_KINDS.has(k)) return 'text'
  return 'icon'
}

/** Newest timestamp of a record (updated, else created), as an ISO string or ''. */
export function stamp(a: ArtifactRecord): string {
  return a.updated_at || a.created_at || ''
}

/** Local calendar day of an ISO timestamp as YYYY-MM-DD, or '' when unparseable. */
export function dayOf(iso: string): string {
  if (!iso) return ''
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return ''
  const d = new Date(t)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

export interface FilterOpts {
  kind?: string
  query?: string
}

/** Keep records matching the kind filter ('' = any) and a case-insensitive query
 *  over name, description, tags and session title. */
export function filterArtifacts(items: ArtifactRecord[], opts: FilterOpts): ArtifactRecord[] {
  const kind = (opts.kind || '').toLowerCase()
  const q = (opts.query || '').trim().toLowerCase()
  return items.filter((a) => {
    if (kind && (a.kind || 'widget').toLowerCase() !== kind) return false
    if (!q) return true
    const hay = [a.name, a.description, a.session_title, ...(a.tags || [])]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    return hay.includes(q)
  })
}

/** Distinct kinds present, sorted, for the filter control. */
export function kindsOf(items: ArtifactRecord[]): string[] {
  return [...new Set(items.map((a) => (a.kind || 'widget').toLowerCase()))].sort()
}

function folderLabel(folders: Folder[], id: string): string {
  const f = folders.find((x) => x.id === id)
  if (!f) return 'Unknown folder'
  if (Array.isArray(f.path) && f.path.length) return f.path.map((p) => p.name).join(' / ')
  if (typeof f.path === 'string' && f.path) return f.path
  return f.name || 'Unnamed folder'
}

function keyAndLabel(a: ArtifactRecord, mode: GroupMode, folders: Folder[]): [string, string] {
  if (mode === 'day') {
    const d = dayOf(stamp(a))
    return d ? [d, d] : ['', 'Undated']
  }
  if (mode === 'folder') {
    const id = a.folder_id || ''
    return id ? [id, folderLabel(folders, id)] : ['', 'Unfiled']
  }
  const key = a.session_key || ''
  if (!key) return ['', 'No session']
  return [key, a.session_title || key]
}

/** Group records, newest group first; items inside a group newest first.
 *  Groups with no key ("No session", "Unfiled", "Undated") always sort last. */
export function groupArtifacts(items: ArtifactRecord[], mode: GroupMode, folders: Folder[] = []): Group[] {
  const map = new Map<string, Group>()
  for (const a of items) {
    const [key, label] = keyAndLabel(a, mode, folders)
    let g = map.get(key)
    if (!g) {
      g = { key, label, items: [], newest: '' }
      map.set(key, g)
    }
    g.items.push(a)
    const s = stamp(a)
    if (s > g.newest) g.newest = s
  }
  const groups = [...map.values()]
  for (const g of groups) g.items.sort((x, y) => stamp(y).localeCompare(stamp(x)))
  groups.sort((x, y) => {
    if (!x.key !== !y.key) return x.key ? -1 : 1
    if (mode === 'day') return y.key.localeCompare(x.key)
    return y.newest.localeCompare(x.newest)
  })
  return groups
}

/** Short relative age for a tile footer, e.g. "5m", "3h", "2d". */
export function ageLabel(iso: string, now: number = Date.now()): string {
  const t = Date.parse(iso)
  if (!iso || Number.isNaN(t)) return ''
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  return `${Math.floor(s / 86400)}d`
}
