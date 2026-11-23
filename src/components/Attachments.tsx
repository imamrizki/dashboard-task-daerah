import { Download, ExternalLink, FileText, Paperclip } from 'lucide-react'
import { useEffect, useState } from 'react'
import { isOpenableFile, isPreviewableImage } from '../../shared/redmine'
import type { RmAttachment } from '../../shared/types'
import { useStore } from '../store'

const MAX_PREVIEW = 8 * 1024 * 1024
// Pratinjau diambil otomatis untuk sebagian gambar saja agar dialog tetap ringan; sisanya lewat klik.
const AUTO_PREVIEW = 8

const fmtSize = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)
const fmtTime = (iso: string) => (iso ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) : '')

function Item({ a, auto, onZoom }: { a: RmAttachment; auto: boolean; onZoom: (url: string, name: string) => void }) {
  const showToast = useStore((s) => s.showToast)
  const image = isPreviewableImage(a.contentType) && a.size <= MAX_PREVIEW
  const [url, setUrl] = useState<string | null>(null)
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle')
  const [busy, setBusy] = useState(false)

  const load = async () => {
    setState('loading')
    const r = await window.api.redmine.attachmentPreview(a.id)
    if (r.ok) {
      setUrl(r.data.dataUrl)
      setState('idle')
    } else setState('error')
  }

  useEffect(() => {
    if (image && auto) void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.id])

  const open = async () => {
    setBusy(true)
    const r = await window.api.redmine.attachmentOpen(a.id)
    setBusy(false)
    if (!r.ok) showToast(r.message)
  }

  const save = async () => {
    setBusy(true)
    const r = await window.api.redmine.attachmentSave(a.id)
    setBusy(false)
    if (!r.ok) showToast(r.message)
    else if (r.data.saved) showToast('Lampiran tersimpan.')
  }

  return (
    <li className="attachment">
      {image && (
        <button className="att-thumb" onClick={() => (url ? onZoom(url, a.filename) : void load())} title={url ? 'Klik untuk memperbesar' : 'Klik untuk memuat pratinjau'} disabled={state === 'loading'}>
          {url ? <img src={url} alt={a.filename} /> : <span className="muted small">{state === 'loading' ? 'Memuat…' : state === 'error' ? 'Gagal memuat. Klik untuk ulang.' : 'Muat pratinjau'}</span>}
        </button>
      )}
      <div className="att-info">
        <div className="att-name">
          <FileText /> <b>{a.filename}</b>
        </div>
        <div className="muted small">
          {fmtSize(a.size)}
          {a.author && ` · ${a.author}`}
          {a.createdOn && ` · ${fmtTime(a.createdOn)}`}
        </div>
        {a.description && <div className="small">{a.description}</div>}
      </div>
      <div className="att-actions">
        {isOpenableFile(a.filename) && (
          <button onClick={() => void open()} disabled={busy} title="Buka dengan aplikasi bawaan Windows">
            <ExternalLink /> Buka
          </button>
        )}
        <button onClick={() => void save()} disabled={busy}>
          <Download /> Simpan
        </button>
      </div>
    </li>
  )
}

export function Attachments({ items }: { items: RmAttachment[] }) {
  const [zoom, setZoom] = useState<{ url: string; name: string } | null>(null)

  useEffect(() => {
    if (!zoom) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setZoom(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [zoom])

  if (items.length === 0) return null
  // Hitung urutan gambar agar hanya AUTO_PREVIEW pertama yang dimuat otomatis.
  let imageIndex = 0
  return (
    <section className="attachments">
      <h3>
        <Paperclip /> Lampiran ({items.length})
      </h3>
      <ul>
        {items.map((a) => {
          const isImg = isPreviewableImage(a.contentType)
          const auto = isImg && imageIndex++ < AUTO_PREVIEW
          return <Item key={a.id} a={a} auto={auto} onZoom={(url, name) => setZoom({ url, name })} />
        })}
      </ul>
      {zoom && (
        <div className="overlay lightbox" role="dialog" aria-modal="true" aria-label={zoom.name} onClick={() => setZoom(null)}>
          <img src={zoom.url} alt={zoom.name} />
          <div className="lightbox-bar">
            <span>{zoom.name}</span>
            <button onClick={() => setZoom(null)}>Tutup (Esc)</button>
          </div>
        </div>
      )}
    </section>
  )
}
