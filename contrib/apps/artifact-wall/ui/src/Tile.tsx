/**
 * One tile on the wall. The preview loads only while the tile is on screen,
 * and HTML/SVG previews are dropped again when it scrolls away, so a large
 * library never holds more live frames than fit in the viewport.
 */
import { useAppApi } from '@kirocrew/app-sdk'
import { FileJson, FileText, Image as ImageIcon, LayoutDashboard, Pin } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ageLabel, stamp, tileMode, type ArtifactRecord } from './group'

const MAX_FRAME_CHARS = 400_000
const FRAME_SCALE = 0.25

function useOnScreen<T extends Element>(): [React.RefObject<T>, boolean] {
  const ref = useRef<T>(null)
  const [on, setOn] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') { setOn(true); return }
    const io = new IntersectionObserver(([e]) => setOn(e.isIntersecting), { rootMargin: '200px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return [ref, on]
}

function frameDoc(kind: string, content: string): string {
  const body = content.length > MAX_FRAME_CHARS ? content.slice(0, MAX_FRAME_CHARS) : content
  if (kind === 'svg') {
    return `<!doctype html><html><body style="margin:0;display:flex;align-items:center;justify-content:center;height:100vh;background:#fff">${body}</body></html>`
  }
  return body
}

function ImagePreview({ slug, alt }: { slug: string; alt: string }) {
  const api = useAppApi()
  const [url, setUrl] = useState('')
  useEffect(() => {
    let alive = true
    let made = ''
    api.raw(`/api/artifacts/${encodeURIComponent(slug)}/asset`)
      .then((r) => r.blob())
      .then((b) => { if (alive) { made = URL.createObjectURL(b); setUrl(made) } })
      .catch(() => {})
    return () => { alive = false; if (made) URL.revokeObjectURL(made) }
  }, [api, slug])
  if (!url) return <div className="w-full h-full animate-pulse bg-[var(--bg-hover)]" />
  return <img src={url} alt={alt} className="w-full h-full object-cover" loading="lazy" />
}

function FramePreview({ slug, kind, title }: { slug: string; kind: string; title: string }) {
  const api = useAppApi()
  const [doc, setDoc] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    api.get<{ content?: string }>(`/api/artifacts/${encodeURIComponent(slug)}`)
      .then((d) => { if (alive) setDoc(frameDoc(kind, d?.content ?? '')) })
      .catch(() => { if (alive) setDoc('') })
    return () => { alive = false }
  }, [api, slug, kind])
  if (doc === null) return <div className="w-full h-full animate-pulse bg-[var(--bg-hover)]" />
  if (!doc) return <KindIcon kind={kind} />
  const pct = `${100 / FRAME_SCALE}%`
  return (
    <div className="w-full h-full overflow-hidden bg-white">
      {/* Empty sandbox: no scripts, no same-origin, no forms. A static first paint is enough for a thumbnail. */}
      <iframe
        title={title}
        sandbox=""
        srcDoc={doc}
        tabIndex={-1}
        aria-hidden="true"
        style={{ width: pct, height: pct, transform: `scale(${FRAME_SCALE})`, transformOrigin: '0 0', border: 0, pointerEvents: 'none' }}
      />
    </div>
  )
}

function KindIcon({ kind }: { kind: string }) {
  const cls = 'w-8 h-8 opacity-40'
  const icon = kind === 'json' ? <FileJson className={cls} />
    : kind === 'image' ? <ImageIcon className={cls} />
    : kind === 'dashboard' || kind === 'canvas' || kind === 'webapp' ? <LayoutDashboard className={cls} />
    : <FileText className={cls} />
  return <div className="w-full h-full flex items-center justify-center bg-[var(--bg-hover)]">{icon}</div>
}

export function Tile({ a, onOpen }: { a: ArtifactRecord; onOpen: (slug: string) => void }) {
  const [ref, on] = useOnScreen<HTMLButtonElement>()
  const kind = (a.kind || 'widget').toLowerCase()
  const mode = tileMode(kind)
  const [seen, setSeen] = useState(false)
  useEffect(() => { if (on) setSeen(true) }, [on])

  let preview: React.ReactNode = <div className="w-full h-full bg-[var(--bg-hover)]" />
  if (mode === 'image' && seen) preview = <ImagePreview slug={a.slug} alt={a.name} />
  else if (mode === 'frame' && on) preview = <FramePreview slug={a.slug} kind={kind} title={a.name} />
  else if (mode === 'text') {
    preview = a.snippet
      ? <div className="w-full h-full p-3 text-[11px] leading-snug text-muted overflow-hidden whitespace-pre-wrap">{a.snippet}</div>
      : <KindIcon kind={kind} />
  } else if (mode === 'icon') preview = <KindIcon kind={kind} />

  return (
    <button
      ref={ref}
      type="button"
      onClick={() => onOpen(a.slug)}
      className="group text-left rounded-lg border border-[var(--border)] overflow-hidden bg-[var(--bg-card)] hover:border-[var(--aim)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--aim)]"
      title={a.name}
      data-testid="artifact-tile"
    >
      <div className="aspect-[4/3] w-full">{preview}</div>
      <div className="px-2.5 py-2 flex items-center gap-1.5 min-w-0">
        {a.pinned && <Pin className="w-3 h-3 shrink-0 opacity-60" aria-label="Pinned" />}
        <span className="text-[13px] truncate flex-1">{a.name || a.slug}</span>
        <span className="text-[11px] text-muted shrink-0">{kind}</span>
        <span className="text-[11px] text-muted shrink-0">{ageLabel(stamp(a))}</span>
      </div>
    </button>
  )
}
