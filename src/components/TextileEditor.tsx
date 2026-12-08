// Editor Textile bergaya toolbar Redmine: tab Edit/Pratinjau, tombol format, dan pintasan Ctrl+B / Ctrl+I / Ctrl+U.
import {
  Bold,
  ChevronDown,
  ChevronUp,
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
  Search,
  SquareCode,
  Strikethrough,
  Underline,
  X,
  type LucideIcon
} from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react'
import type { RmAttachment } from '../../shared/types'
import { insertOwnLine } from '../lib/attachPaste'
import { findAll, segments, step } from '../lib/findText'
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
  onFiles,
  findable = false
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
  // Ctrl+F di editor membuka bilah Cari teks (sorotan di Edit dan Pratinjau).
  findable?: boolean
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [tabState, setTabState] = useState<TxTab>('edit')
  const tab = tabProp ?? tabState
  const setTab = (t: TxTab) => (onTab ? onTab(t) : setTabState(t))
  const [help, setHelp] = useState(false)
  const [dropping, setDropping] = useState(false)
  const depth = useRef(0)
  const picker = useRef<HTMLInputElement>(null)

  // ---- Cari teks ----
  const [findOpen, setFindOpen] = useState(false)
  const [q, setQ] = useState('')
  const [cur, setCur] = useState(0)
  const [previewCount, setPreviewCount] = useState(0)
  const findInput = useRef<HTMLInputElement>(null)
  const hl = useRef<HTMLDivElement>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  const active = findable && findOpen && q !== ''
  const starts = useMemo(() => (active ? findAll(value, q) : []), [active, value, q])
  // Di tab Pratinjau yang dihitung adalah teks yang tampil (markup Textile tidak ikut).
  const total = tab === 'preview' ? previewCount : starts.length
  const idx = total ? Math.min(cur, total - 1) : 0

  const openFind = () => {
    const el = ref.current
    const sel = el && el.selectionEnd > el.selectionStart ? el.value.slice(el.selectionStart, el.selectionEnd) : ''
    if (sel && sel.length <= 100 && !sel.includes('\n')) {
      setQ(sel)
      setCur(0)
    }
    setFindOpen(true)
    requestAnimationFrame(() => {
      findInput.current?.focus()
      findInput.current?.select()
    })
  }

  const closeFind = () => {
    setFindOpen(false)
    const el = ref.current
    const s = starts[idx]
    if (el && tab !== 'preview') {
      el.focus()
      if (s !== undefined) el.setSelectionRange(s, s + q.length)
    }
  }

  // Lapisan sorotan mengikuti lebar isi textarea (tanpa scrollbar) dan posisi gulirnya; kemunculan aktif digulir ke tengah.
  useLayoutEffect(() => {
    const el = ref.current
    const h = hl.current
    if (!el || !h) return
    h.style.right = `${el.offsetWidth - el.clientWidth}px`
    const m = h.querySelector<HTMLElement>('mark.cur')
    if (m && (m.offsetTop < el.scrollTop || m.offsetTop + m.offsetHeight > el.scrollTop + el.clientHeight))
      el.scrollTop = Math.max(0, m.offsetTop - el.clientHeight / 3)
    h.scrollTop = el.scrollTop
  }, [starts, idx, tab])

  // Pratinjau: sorot lewat CSS Custom Highlight API (tanpa mengubah DOM hasil RichText).
  useEffect(() => {
    const box = previewRef.current
    const reg = typeof CSS !== 'undefined' ? CSS.highlights : undefined
    if (!reg) return
    reg.delete('tx-find')
    reg.delete('tx-find-cur')
    if (!active || !box || tab === 'edit') return setPreviewCount(0)
    const needle = q.toLowerCase()
    const ranges: Range[] = []
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n && ranges.length < 5000; n = walker.nextNode()) {
      const t = (n.nodeValue ?? '').toLowerCase()
      for (let i = t.indexOf(needle); i !== -1; i = t.indexOf(needle, i + needle.length)) {
        const r = new Range()
        r.setStart(n, i)
        r.setEnd(n, i + needle.length)
        ranges.push(r)
      }
    }
    setPreviewCount(ranges.length)
    reg.set('tx-find', new Highlight(...ranges))
    if (tab === 'preview' && ranges.length) {
      const r = ranges[Math.min(cur, ranges.length - 1)]
      reg.set('tx-find-cur', new Highlight(r))
      r.startContainer.parentElement?.scrollIntoView({ block: 'nearest' })
    }
    return () => {
      reg.delete('tx-find')
      reg.delete('tx-find-cur')
    }
  }, [active, q, value, tab, cur])

  const onFindKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      setCur(step(idx, total, e.shiftKey ? -1 : 1))
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      closeFind()
    }
  }

  const onEditorKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!findable || !(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'f') return
    e.preventDefault()
    openFind()
  }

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
    <div className={`tx-editor ${disabled ? 'disabled' : ''} ${fill ? 'tx-fill' : ''} ${tab === 'split' ? 'tx-split' : ''}`} onKeyDown={onEditorKey}>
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
        {findable && (
          <button
            type="button"
            className={`tx-btn ${findOpen ? 'active' : ''}`}
            title="Cari teks di catatan (Ctrl+F)"
            aria-label="Cari teks"
            onClick={() => (findOpen ? closeFind() : openFind())}
          >
            <Search />
          </button>
        )}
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
      {findable && findOpen && (
        <div className="tx-find" role="search">
          <Search />
          <input
            ref={findInput}
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setCur(0)
            }}
            onKeyDown={onFindKey}
            placeholder="Cari teks…"
            aria-label="Cari teks di catatan"
            spellCheck={false}
          />
          <span className={`tx-find-n small ${q && total === 0 ? 'none' : 'muted'}`} aria-live="polite">
            {q ? (total ? `${idx + 1}/${total}` : 'Tidak ada') : ''}
          </span>
          <button type="button" className="tx-btn" title="Sebelumnya (Shift+Enter)" aria-label="Sebelumnya" disabled={!total} onClick={() => setCur(step(idx, total, -1))}>
            <ChevronUp />
          </button>
          <button type="button" className="tx-btn" title="Berikutnya (Enter)" aria-label="Berikutnya" disabled={!total} onClick={() => setCur(step(idx, total, 1))}>
            <ChevronDown />
          </button>
          <button type="button" className="tx-btn" title="Tutup (Esc)" aria-label="Tutup pencarian" onClick={closeFind}>
            <X />
          </button>
        </div>
      )}
      <div className={`tx-body ${dropping ? 'tx-dropping' : ''}`} {...dnd}>
        {tab !== 'preview' && findable && (
          <div className="tx-area">
            <div className="tx-hl" ref={hl} aria-hidden="true">
              {active &&
                segments(value, starts, q.length).map((s, i) =>
                  s.match === undefined ? s.text : <mark key={i} className={s.match === idx ? 'cur' : undefined}>{s.text}</mark>
                )}
              {' '}
            </div>
            <textarea
              ref={ref}
              id={id}
              rows={rows}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={onKey}
              onPaste={onPaste}
              onScroll={(e) => hl.current && (hl.current.scrollTop = e.currentTarget.scrollTop)}
              disabled={disabled}
              maxLength={maxLength}
              placeholder={placeholder}
              aria-label={ariaLabel}
              spellCheck={false}
            />
          </div>
        )}
        {tab !== 'preview' && !findable && (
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
          <div ref={previewRef} className="tx-preview" style={fill ? undefined : { minHeight: `${rows * 1.45 + 1.2}em` }} aria-label="Pratinjau">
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
