// Tombol "Salin" dengan pilihan format: teks biasa, Markdown, WhatsApp, Textile, format kaya (Word/Email), dan kode HTML.
import { Check, ChevronDown, Copy } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { exportTextile, type ExportFormat } from '../../shared/textileExport'
import { useRm } from '../rmStore'
import { useStore } from '../store'

type Choice = { id: ExportFormat | 'rich'; label: string; hint: string }

const CHOICES: Choice[] = [
  { id: 'plain', label: 'Teks biasa', hint: 'Tanpa format, untuk Notepad atau kolom teks apa pun' },
  { id: 'rich', label: 'Format kaya (Word, Email)', hint: 'Tebal, judul, daftar, dan tabel ikut saat ditempel' },
  { id: 'whatsapp', label: 'WhatsApp / Telegram', hint: '*tebal*, _miring_, ~coret~, `kode`' },
  { id: 'markdown', label: 'Markdown', hint: 'Untuk GitLab, GitHub, Notion, Obsidian' },
  { id: 'textile', label: 'Textile (Redmine)', hint: 'Langsung tempel ke deskripsi atau komentar task' },
  { id: 'html', label: 'Kode HTML', hint: 'Sumber HTML sebagai teks' }
]

const LAST_KEY = 'notes.copyFormat'

function readLast(): Choice['id'] {
  try {
    const v = localStorage.getItem(LAST_KEY)
    return CHOICES.some((c) => c.id === v) ? (v as Choice['id']) : 'plain'
  } catch {
    return 'plain'
  }
}

export function CopyMenu({ title, body }: { title: string; body: string }) {
  const [open, setOpen] = useState(false)
  const [last, setLast] = useState(readLast)
  const [done, setDone] = useState<Choice['id'] | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const baseUrl = useRm((s) => s.settings?.baseUrl)
  const showToast = useStore((s) => s.showToast)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const copy = async (c: Choice) => {
    setOpen(false)
    const base = baseUrl?.replace(/\/+$/, '')
    const opts = { title, issueUrl: base ? (id: number) => `${base}/issues/${id}` : undefined }
    const r =
      c.id === 'rich'
        ? await window.api.clipboard.writeRich(exportTextile(body, 'plain', opts), exportTextile(body, 'html', opts))
        : await window.api.clipboard.writeRich(exportTextile(body, c.id, opts))
    if (!r.ok) {
      showToast(r.message)
      return
    }
    showToast(`Disalin sebagai ${c.label}`)
    setLast(c.id)
    setDone(c.id)
    setTimeout(() => setDone(null), 1500)
    try {
      localStorage.setItem(LAST_KEY, c.id)
    } catch {
      /* abaikan */
    }
  }

  const lastChoice = CHOICES.find((c) => c.id === last) ?? CHOICES[0]!
  const empty = !title.trim() && !body.trim()

  return (
    <div className="copy-menu" ref={ref}>
      <div className="copy-split">
        <button className="copy-main" onClick={() => void copy(lastChoice)} disabled={empty} title={`Salin sebagai ${lastChoice.label}`}>
          {done === lastChoice.id ? <Check /> : <Copy />} Salin
          <span className="muted small copy-fmt">{lastChoice.label.split(' (')[0]}</span>
        </button>
        <button
          className="copy-toggle"
          onClick={() => setOpen((o) => !o)}
          disabled={empty}
          aria-haspopup="menu"
          aria-expanded={open}
          title="Pilih format salin"
        >
          <ChevronDown />
        </button>
      </div>
      {open && (
        <ul className="copy-list" role="menu" aria-label="Salin sebagai">
          {CHOICES.map((c) => (
            <li key={c.id} role="none">
              <button role="menuitem" onClick={() => void copy(c)} className={c.id === last ? 'current' : ''}>
                <b>{c.label}</b>
                <span className="muted small">{c.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
