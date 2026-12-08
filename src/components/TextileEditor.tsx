// Editor Textile bergaya toolbar Redmine: tab Edit/Pratinjau, tombol format, dan pintasan Ctrl+B / Ctrl+I / Ctrl+U.
import {
  Bold,
  CircleQuestionMark,
  Code,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link,
  List,
  ListOrdered,
  Quote,
  SquareCode,
  Strikethrough,
  Underline,
  type LucideIcon
} from 'lucide-react'
import { useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react'
import type { RmAttachment } from '../../shared/types'
import { insertOwnLine } from '../lib/attachPaste'
import { insertBlock, prefixLines, wrapSelection, type Edit } from '../lib/textileEdit'
import { RichText } from './RichText'

interface Tool {
  label: string
  key?: string
  Icon: LucideIcon
  run: (v: string, a: number, b: number) => Edit
}

const TOOLS: (Tool | '|')[] = [
  { label: 'Tebal', key: 'b', Icon: Bold, run: (v, a, b) => wrapSelection(v, a, b, '*', '*', 'teks tebal') },
  { label: 'Miring', key: 'i', Icon: Italic, run: (v, a, b) => wrapSelection(v, a, b, '_', '_', 'teks miring') },
  { label: 'Garis bawah', key: 'u', Icon: Underline, run: (v, a, b) => wrapSelection(v, a, b, '+', '+', 'teks') },
  { label: 'Coret', Icon: Strikethrough, run: (v, a, b) => wrapSelection(v, a, b, '-', '-', 'teks') },
  { label: 'Kode', Icon: Code, run: (v, a, b) => wrapSelection(v, a, b, '@', '@', 'kode') },
  '|',
  { label: 'Judul 1', Icon: Heading1, run: (v, a, b) => prefixLines(v, a, b, 'h1. ', true) },
  { label: 'Judul 2', Icon: Heading2, run: (v, a, b) => prefixLines(v, a, b, 'h2. ', true) },
  { label: 'Judul 3', Icon: Heading3, run: (v, a, b) => prefixLines(v, a, b, 'h3. ', true) },
  '|',
  { label: 'Daftar berbutir', Icon: List, run: (v, a, b) => prefixLines(v, a, b, '* ') },
  { label: 'Daftar bernomor', Icon: ListOrdered, run: (v, a, b) => prefixLines(v, a, b, '# ') },
  { label: 'Kutipan', Icon: Quote, run: (v, a, b) => prefixLines(v, a, b, 'bq. ', true) },
  { label: 'Blok kode (pre)', Icon: SquareCode, run: (v, a, b) => insertBlock(v, a, b, '<pre>\n', '\n</pre>', 'kode') },
  '|',
  {
    label: 'Tautan',
    Icon: Link,
    run: (v, a, b) => {
      const sel = v.slice(a, b) || 'teks tautan'
      const ins = `"${sel}":https://`
      const value = v.slice(0, a) + ins + v.slice(b)
      // Kursor di bagian URL agar langsung bisa diketik.
      return { value, selStart: a + ins.length, selEnd: a + ins.length }
    }
  }
]

export type TxTab = 'edit' | 'preview' | 'split'

const HELP: [string, string][] = [
  ['*tebal*', 'tebal'],
  ['_miring_', 'miring'],
  ['+garis bawah+', 'garis bawah'],
  ['-coret-', 'coret'],
  ['@kode@', 'kode sebaris'],
  ['h3. Judul', 'judul'],
  ['* butir / # nomor', 'daftar (** untuk tingkat 2)'],
  ['bq. teks', 'kutipan'],
  ['<pre>…</pre>', 'blok kode'],
  ['"teks":https://…', 'tautan'],
  ['!gambar.png!', 'gambar dari lampiran'],
  ['#12345', 'rujukan task'],
  ['|_. A |_. B |', 'tabel (baris judul)']
]

export function TextileEditor({
  value,
  onChange,
  rows = 6,
  disabled,
  maxLength,
  placeholder,
  attachments,
  ariaLabel,
  id,
  fill = false,
  split = false,
  tab: tabProp,
  onTab,
  onIssue,
  onFiles
}: {
  value: string
  onChange: (v: string) => void
  rows?: number
  disabled?: boolean
  maxLength?: number
  placeholder?: string
  attachments?: RmAttachment[]
  ariaLabel?: string
  id?: string
  // fill: memenuhi tinggi wadah (flex). split: tersedia tab Berdampingan (edit + pratinjau langsung).
  fill?: boolean
  split?: boolean
  // Tab terkontrol dari luar (opsional), misalnya agar pilihan tab diingat.
  tab?: TxTab
  onTab?: (t: TxTab) => void
  onIssue?: (id: number) => void
  // Berkas yang ditempel, diseret, atau dipilih; mengembalikan teks Textile untuk disisipkan (null = batal).
  onFiles?: (files: File[]) => Promise<string | null>
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [tabState, setTabState] = useState<TxTab>('edit')
  const tab = tabProp ?? tabState
  const setTab = (t: TxTab) => (onTab ? onTab(t) : setTabState(t))
  const [help, setHelp] = useState(false)
  const [dropping, setDropping] = useState(false)
  const depth = useRef(0)
  const picker = useRef<HTMLInputElement>(null)

  // Teks sisipan diletakkan di posisi kursor saat berkas masuk (berkas dibaca dulu secara asinkron).
  const addFiles = async (files: File[]) => {
    const el = ref.current
    if (!onFiles || files.length === 0 || disabled) return
    const a = el?.selectionStart ?? value.length
    const b = el?.selectionEnd ?? a
    const text = await onFiles(files)
    if (!text) return
    const cur = ref.current?.value ?? value
    const r = insertOwnLine(cur, Math.min(a, cur.length), Math.min(b, cur.length), text)
    if (maxLength && r.value.length > maxLength) return
    onChange(r.value)
    requestAnimationFrame(() => {
      ref.current?.focus()
      ref.current?.setSelectionRange(r.selStart, r.selEnd)
    })
  }

  const hasFiles = (e: DragEvent) => !!onFiles && !disabled && e.dataTransfer.types.includes('Files')
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = [...e.clipboardData.files]
    if (!onFiles || files.length === 0) return
    e.preventDefault()
    void addFiles(files)
  }
  const dnd = onFiles
    ? {
        onDragEnter: (e: DragEvent) => {
          if (!hasFiles(e)) return
          e.preventDefault()
          depth.current++
          setDropping(true)
        },
        onDragOver: (e: DragEvent) => {
          if (!hasFiles(e)) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
        },
        onDragLeave: () => {
          depth.current = Math.max(0, depth.current - 1)
          if (depth.current === 0) setDropping(false)
        },
        onDrop: (e: DragEvent) => {
          depth.current = 0
          setDropping(false)
          if (!hasFiles(e)) return
          e.preventDefault()
          void addFiles([...e.dataTransfer.files])
        }
      }
    : {}

  const apply = (t: Tool) => {
    const el = ref.current
    if (!el || disabled) return
    const r = t.run(value, el.selectionStart, el.selectionEnd)
    if (maxLength && r.value.length > maxLength) return
    onChange(r.value)
    // Pilihan dipulihkan setelah React memperbarui isi textarea.
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(r.selStart, r.selEnd)
    })
  }

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return
    const t = TOOLS.find((x): x is Tool => x !== '|' && x.key === e.key.toLowerCase())
    if (t) {
      e.preventDefault()
      apply(t)
    }
  }

  return (
    <div className={`tx-editor ${disabled ? 'disabled' : ''} ${fill ? 'tx-fill' : ''} ${tab === 'split' ? 'tx-split' : ''}`}>
      <div className="tx-bar" role="toolbar" aria-label="Format teks">
        <div className="tx-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'edit'} className={tab === 'edit' ? 'active' : ''} onClick={() => setTab('edit')}>
            Edit
          </button>
          <button type="button" role="tab" aria-selected={tab === 'preview'} className={tab === 'preview' ? 'active' : ''} onClick={() => setTab('preview')}>
            Pratinjau
          </button>
          {split && (
            <button type="button" role="tab" aria-selected={tab === 'split'} className={tab === 'split' ? 'active' : ''} onClick={() => setTab('split')}>
              Berdampingan
            </button>
          )}
        </div>
        {TOOLS.map((t, i) =>
          t === '|' ? (
            <span key={i} className="tx-sep" />
          ) : (
            <button
              key={t.label}
              type="button"
              className="tx-btn"
              title={t.key ? `${t.label} (Ctrl+${t.key.toUpperCase()})` : t.label}
              aria-label={t.label}
              disabled={disabled || tab === 'preview'}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => apply(t)}
            >
              <t.Icon />
            </button>
          )
        )}
        {onFiles && (
          <>
            <span className="tx-sep" />
            <button
              type="button"
              className="tx-btn"
              title="Sisipkan gambar atau berkas (bisa juga tempel Ctrl+V atau seret ke sini)"
              aria-label="Sisipkan gambar atau berkas"
              disabled={disabled || tab === 'preview'}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => picker.current?.click()}
            >
              <ImagePlus />
            </button>
            <input
              ref={picker}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                const files = [...(e.target.files ?? [])]
                e.target.value = ''
                void addFiles(files)
              }}
            />
          </>
        )}
        <span className="spacer" />
        <button
          type="button"
          className={`tx-btn ${help ? 'active' : ''}`}
          title="Bantuan format Textile"
          aria-label="Bantuan format"
          onClick={() => setHelp((h) => !h)}
        >
          <CircleQuestionMark />
        </button>
      </div>
      {help && (
        <dl className="tx-help small">
          {HELP.map(([code, desc]) => (
            <div key={code}>
              <dt>
                <code>{code}</code>
              </dt>
              <dd className="muted">{desc}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className={`tx-body ${dropping ? 'tx-dropping' : ''}`} {...dnd}>
        {tab !== 'preview' && (
          <textarea
            ref={ref}
            id={id}
            rows={rows}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKey}
            onPaste={onPaste}
            disabled={disabled}
            maxLength={maxLength}
            placeholder={placeholder}
            aria-label={ariaLabel}
            spellCheck={false}
          />
        )}
        {tab !== 'edit' && (
          <div className="tx-preview" style={fill ? undefined : { minHeight: `${rows * 1.45 + 1.2}em` }} aria-label="Pratinjau">
            {value.trim() ? (
              <RichText text={value} attachments={attachments} onIssue={onIssue} />
            ) : (
              <p className="muted small">Belum ada teks untuk dipratinjau.</p>
            )}
          </div>
        )}
        {dropping && <div className="tx-drop">Lepas untuk melampirkan</div>}
      </div>
    </div>
  )
}
