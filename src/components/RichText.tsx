// Menampilkan teks Textile Redmine (deskripsi, catatan) sebagai elemen React. Tidak memakai innerHTML.
// Gambar !nama.png! diambil dari lampiran ticket lewat proses utama; gambar dari URL luar tidak dimuat (ditampilkan sebagai tautan).
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { isPreviewableImage } from '../../shared/redmine'
import { parseTextile, type Block, type Inline } from '../../shared/textile'
import type { RmAttachment } from '../../shared/types'
import { useStore } from '../store'
import { ExtLink } from './Linkify'

interface Ctx {
  attachments: RmAttachment[]
  onIssue?: (id: number) => void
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
      {zoom && (
        <div className="overlay lightbox" role="dialog" aria-modal="true" aria-label={a.filename} onClick={() => setZoom(false)}>
          <img src={url} alt={alt} />
          <div className="lightbox-bar">
            <span>{a.filename}</span>
            <button onClick={() => setZoom(false)}>Tutup</button>
          </div>
        </div>
      )}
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
        if (a && isPreviewableImage(a.contentType)) return <AttachmentImage key={i} a={a} alt={n.alt} />
        if (/^https?:\/\//i.test(n.src)) return <ExtLink key={i} href={n.src}>{`[gambar] ${n.alt}`}</ExtLink>
        return (
          <span key={i} className="muted" title="Lampiran tidak ditemukan di ticket ini">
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
  className = ''
}: {
  text: string
  attachments?: RmAttachment[]
  onIssue?: (id: number) => void
  className?: string
}) {
  const blocks = useMemo(() => parseTextile(text), [text])
  return <div className={`rich ${className}`}>{renderBlocks(blocks, { attachments, onIssue })}</div>
}
