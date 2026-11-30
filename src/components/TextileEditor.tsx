// Editor Textile bergaya toolbar Redmine: tab Edit/Pratinjau, tombol format, dan pintasan Ctrl+B / Ctrl+I / Ctrl+U.
import {
  Bold,
  CircleQuestionMark,
  Code,
  Heading1,
  Heading2,
  Heading3,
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
import { useRef, useState, type KeyboardEvent } from 'react'
import type { RmAttachment } from '../../shared/types'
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
  onIssue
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
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [tabState, setTabState] = useState<TxTab>('edit')
  const tab = tabProp ?? tabState
  const setTab = (t: TxTab) => (onTab ? onTab(t) : setTabState(t))
  const [help, setHelp] = useState(false)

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
      <div className="tx-body">
        {tab !== 'preview' && (
          <textarea
            ref={ref}
            id={id}
            rows={rows}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKey}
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
      </div>
    </div>
  )
}
