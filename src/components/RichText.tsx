// Menampilkan teks Textile Redmine (deskripsi, catatan) sebagai elemen React. Tidak memakai innerHTML.
// Gambar !nama.png! diambil dari lampiran task lewat proses utama; gambar dari URL luar tidak dimuat (ditampilkan sebagai tautan).
import { Image as ImageIcon } from 'lucide-react'
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { isPreviewableImage } from '../../shared/redmine'
import { fmtSize } from '../lib/paths'
import { parseTextile, type Block, type Inline } from '../../shared/textile'
import type { RmAttachment } from '../../shared/types'
import { useRm } from '../rmStore'
import { useStore } from '../store'
import { ExtLink } from './Linkify'

interface Ctx {
  attachments: RmAttachment[]
  onIssue?: (id: number) => void
  // 'file': gambar ditampilkan sebagai info berkas (nama, ukuran); dimuat saat diklik. Dipakai di riwayat task.
  images: 'inline' | 'file'
}

// Pratinjau gambar lampiran di-cache per id selama aplikasi berjalan.
const previewCache = new Map<number, string>()

// Gambar yang belum diunggah (tempelan di form edit) memakai id negatif dan pratinjau lokal.
export function rememberPreview(id: number, dataUrl: string): void {
  previewCache.set(id, dataUrl)
}

function AttachmentImage({ a, alt }: { a: RmAttachment; alt: string }) {
  const showToast = useStore((s) => s.showToast)
  const [url, setUrl] = useState<string | null>(previewCache.get(a.id) ?? null)
  const [failed, setFailed] = useState(false)
  const [zoom, setZoom] = useState(false)

  useEffect(() => {
    if (url) return
    if (a.id < 0) {
      setUrl(previewCache.get(a.id) ?? null)
      return
    }
    let alive = true
    void window.api.redmine.attachmentPreview(a.id).then((r) => {
      if (!alive) return
      if (r.ok) {
        previewCache.set(a.id, r.data.dataUrl)
        setUrl(r.data.dataUrl)
      } else setFailed(true)
    })
    return () => {
      alive = false
    }
  }, [a.id, url])

  if (failed)
    return (
      <button type="button" className="link-btn" onClick={() => void window.api.redmine.attachmentOpen(a.id).then((r) => !r.ok && showToast(r.message))}>
        {a.filename}
      </button>
    )
  if (!url) return <span className="rt-img-loading muted small">Memuat {a.filename}…</span>
  return (
    <>
      <button type="button" className="rt-img" onClick={() => setZoom(true)} title={`${a.filename} · klik untuk memperbesar`}>
        <img src={url} alt={alt} />
      </button>
      {zoom && <Lightbox url={url} name={a.filename} alt={alt} onClose={() => setZoom(false)} />}
    </>
  )
}

// Gambar diperbesar di atas modal. Tutup dengan klik di mana saja, tombol Tutup, atau Esc.
function Lightbox({ url, name, alt, onClose }: { url: string; name: string; alt?: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  return (
    <div className="overlay lightbox" role="dialog" aria-modal="true" aria-label={name} onClick={onClose}>
      <img src={url} alt={alt ?? name} />
      <div className="lightbox-bar">
        <span>{name}</span>
        <button type="button" onClick={onClose}>Tutup (Esc)</button>
      </div>
    </div>
  )
}

// Info berkas gambar (tanpa memuat gambarnya). Klik: muat pratinjau dan tampilkan di lightbox; bila gagal, buka berkasnya.
function AttachmentFile({ a }: { a: RmAttachment }) {
  const showToast = useStore((s) => s.showToast)
  const [url, setUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const open = async () => {
    const cached = previewCache.get(a.id)
    if (cached) return setUrl(cached)
    setLoading(true)
    const r = await window.api.redmine.attachmentPreview(a.id)
    setLoading(false)
    if (r.ok) {
      previewCache.set(a.id, r.data.dataUrl)
      setUrl(r.data.dataUrl)
    } else {
      const o = await window.api.redmine.attachmentOpen(a.id)
      if (!o.ok) showToast(o.message)
    }
  }

  return (
    <>
      <button type="button" className="rt-file" onClick={() => void open()} disabled={loading} title={`${a.filename} · klik untuk melihat`}>
        <ImageIcon />
        <span className="rt-file-name">{a.filename}</span>
        {a.size > 0 && <span className="muted">{fmtSize(a.size)}</span>}
        {loading && <span className="muted">memuat…</span>}
      </button>
      {url && <Lightbox url={url} name={a.filename} onClose={() => setUrl(null)} />}
    </>
  )
}

function renderInline(nodes: Inline[], ctx: Ctx): ReactNode[] {
  return nodes.map((n, i) => {
    switch (n.t) {
      case 'text':
        return <Fragment key={i}>{n.v}</Fragment>
      case 'br':
        return <br key={i} />
      case 'b':
        return <strong key={i}>{renderInline(n.c, ctx)}</strong>
      case 'i':
        return <em key={i}>{renderInline(n.c, ctx)}</em>
      case 'u':
        return <u key={i}>{renderInline(n.c, ctx)}</u>
      case 's':
        return <del key={i}>{renderInline(n.c, ctx)}</del>
      case 'cite':
        return <cite key={i}>{renderInline(n.c, ctx)}</cite>
      case 'sup':
        return <sup key={i}>{renderInline(n.c, ctx)}</sup>
      case 'sub':
        return <sub key={i}>{renderInline(n.c, ctx)}</sub>
      case 'code':
        return <code key={i}>{n.v}</code>
      case 'link': {
        // URL mentah (teks = alamat): biarkan ExtLink memilih label, mis. BUGFIX#123 untuk task Redmine.
        const bare = n.c.length === 1 && n.c[0]!.t === 'text' && n.c[0]!.v === n.href
        return bare ? (
          <ExtLink key={i} href={n.href} />
        ) : (
          <ExtLink key={i} href={n.href}>
            {renderInline(n.c, ctx)}
          </ExtLink>
        )
      }
      case 'issue':
        return ctx.onIssue ? (
          <button key={i} type="button" className="link-btn rt-issue" onClick={() => ctx.onIssue!(n.id)} title={`Buka task #${n.id}`}>
            #{n.id}
          </button>
        ) : (
          <Fragment key={i}>#{n.id}</Fragment>
        )
      case 'img': {
        const name = decodeURIComponent(n.src.split('/').pop() ?? n.src).toLowerCase()
        const a = ctx.attachments.find((x) => x.filename.toLowerCase() === name)
        if (a && isPreviewableImage(a.contentType))
          return ctx.images === 'file' ? <AttachmentFile key={i} a={a} /> : <AttachmentImage key={i} a={a} alt={n.alt} />
        if (/^https?:\/\//i.test(n.src)) return <ExtLink key={i} href={n.src}>{`[gambar] ${n.alt}`}</ExtLink>
        return (
          <span key={i} className="muted" title="Lampiran tidak ditemukan di task ini">
            [gambar: {n.src}]
          </span>
        )
      }
    }
  })
}

function renderBlocks(blocks: Block[], ctx: Ctx): ReactNode[] {
  return blocks.map((b, i) => {
    switch (b.t) {
      case 'p':
        return <p key={i}>{renderInline(b.c, ctx)}</p>
      case 'h': {
        // h1–h3 di dalam dialog dirender sebagai judul kecil agar tidak mengalahkan judul halaman.
        const Tag = (['h4', 'h4', 'h5', 'h6', 'h6', 'h6'] as const)[b.level - 1]!
        return (
          <Tag key={i} className={`rt-h rt-h${b.level}`}>
            {renderInline(b.c, ctx)}
          </Tag>
        )
      }
      case 'quote':
        return <blockquote key={i}>{renderBlocks(b.c, ctx)}</blockquote>
      case 'pre':
        return <pre key={i}>{b.v}</pre>
      case 'list': {
        const Tag = b.ordered ? 'ol' : 'ul'
        return (
          <Tag key={i}>
            {b.items.map((it, k) => (
              <li key={k}>
                {renderInline(it.c, ctx)}
                {it.sub && renderBlocks([it.sub], ctx)}
              </li>
            ))}
          </Tag>
        )
      }
      case 'table':
        return (
          <div key={i} className="rt-table-wrap">
            <table>
              <tbody>
                {b.rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((cell, c) => (cell.head ? <th key={c}>{renderInline(cell.c, ctx)}</th> : <td key={c}>{renderInline(cell.c, ctx)}</td>))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
    }
  })
}

export function RichText({
  text,
  attachments = [],
  onIssue,
  className = '',
  images = 'inline'
}: {
  text: string
  attachments?: RmAttachment[]
  onIssue?: (id: number) => void
  className?: string
  images?: 'inline' | 'file'
}) {
  const blocks = useMemo(() => parseTextile(text), [text])
  // Rujukan #12345 selalu bisa diklik; bawaannya membuka modal task.
  return <div className={`rich ${className}`}>{renderBlocks(blocks, { attachments, onIssue: onIssue ?? useRm.getState().openTask, images })}</div>
}
