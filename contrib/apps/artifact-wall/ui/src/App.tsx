/**
 * Artifact Wall: every artifact your sessions produced, as a thumbnail grid,
 * grouped by session, folder or day, newest first. Read-only.
 */
import { useAppApi, useNavigate } from '@kirocrew/app-sdk'
import { Btn, EmptyState, PageHeader, SearchInput, Select } from '@kirocrew/app-sdk/ui'
import { LayoutGrid } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { filterArtifacts, groupArtifacts, kindsOf, type ArtifactRecord, type Folder, type GroupMode } from './group'
import { Tile } from './Tile'

const MODES: GroupMode[] = ['session', 'folder', 'day']
const MODE_LABELS = ['By session', 'By folder', 'By day']
const COLLAPSE_AT = 12

export default function ArtifactWall() {
  const api = useAppApi()
  const navigate = useNavigate()
  const [items, setItems] = useState<ArtifactRecord[] | null>(null)
  const [folders, setFolders] = useState<Folder[]>([])
  const [error, setError] = useState('')
  const [mode, setMode] = useState<GroupMode>(() => (localStorage.getItem('artifact-wall:mode') as GroupMode) || 'session')
  const [kind, setKind] = useState('')
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})

  useEffect(() => { localStorage.setItem('artifact-wall:mode', mode) }, [mode])

  const load = useCallback(() => {
    setError('')
    api.get<{ artifacts?: ArtifactRecord[] }>('/api/artifacts?snippet=1')
      .then((r) => setItems(r?.artifacts ?? []))
      .catch((e) => { setItems([]); setError(String(e?.message ?? e)) })
    api.get<{ folders?: Folder[] }>('/api/artifact-folders')
      .then((r) => setFolders(r?.folders ?? []))
      .catch(() => setFolders([]))
  }, [api])

  useEffect(load, [load])

  const all = items ?? []
  const kinds = useMemo(() => kindsOf(all), [all])
  const groups = useMemo(
    () => groupArtifacts(filterArtifacts(all, { kind, query }), mode, folders),
    [all, kind, query, mode, folders],
  )
  const open = useCallback((slug: string) => navigate(`/artifacts/${encodeURIComponent(slug)}`), [navigate])
  const shown = groups.reduce((n, g) => n + g.items.length, 0)

  return (
    <div className="pb-10">
      <PageHeader
        title="Artifact Wall"
        subtitle={items === null ? 'Loading' : `${shown} of ${all.length} artifacts in ${groups.length} groups`}
        actions={<Btn onClick={load}>Refresh</Btn>}
      />
      <div className="px-4 md:px-6 flex flex-wrap items-center gap-2 mb-4">
        <Select
          options={MODES}
          optionLabels={MODE_LABELS}
          value={mode}
          onChange={(v) => setMode(v as GroupMode)}
          aria-label="Group by"
        />
        <Select options={kinds} value={kind} onChange={setKind} clearLabel="All types" aria-label="Type" />
        <SearchInput
          className="flex-1 min-w-[180px] max-w-[360px]"
          placeholder="Search name, tag or session"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search"
        />
      </div>

      {error && <div className="px-4 md:px-6 mb-4 text-[13px] text-danger-text">Could not load artifacts: {error}</div>}

      {items !== null && shown === 0 && (
        <EmptyState
          icon={<LayoutGrid />}
          title={all.length ? 'Nothing matches' : 'No artifacts yet'}
          subtitle={all.length ? 'Clear the type filter or the search.' : 'Artifacts your sessions save will appear here.'}
        />
      )}

      <div className="px-4 md:px-6 flex flex-col gap-6">
        {groups.map((g) => {
          const id = `${mode}:${g.key}`
          const full = expanded[id] || g.items.length <= COLLAPSE_AT
          const list = full ? g.items : g.items.slice(0, COLLAPSE_AT)
          return (
            <section key={id} aria-label={g.label}>
              <div className="flex items-baseline gap-2 mb-2">
                <h2 className="text-[14px] font-semibold truncate">{g.label}</h2>
                <span className="text-[12px] text-muted">{g.items.length}</span>
              </div>
              <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
                {list.map((a) => <Tile key={a.slug} a={a} onOpen={open} />)}
              </div>
              {!full && (
                <button
                  type="button"
                  className="mt-2 text-[12px] text-aim hover:underline"
                  onClick={() => setExpanded((s) => ({ ...s, [id]: true }))}
                >
                  Show all {g.items.length}
                </button>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}
