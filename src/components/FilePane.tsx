// Satu panel file manager dua panel (seperti WinSCP): kiri = folder lokal, kanan = server.
// Panel ini hanya menampilkan dan memilih; semua aksi (buka, transfer, hapus, ...) ditangani FileManager.
import { ArrowDown, ArrowUp, CornerLeftUp, File, Folder, Home, Link2, RefreshCw } from 'lucide-react'
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { breadcrumbs, fmtSize, localCrumbs } from '../lib/paths'

export type Side = 'local' | 'remote'

export interface PaneEntry {
  name: string
  dir: boolean
  link: boolean
  size: number
  mtime: number
  // Hanya server.
  mode?: string
  owner?: string
  group?: string
  uid?: number
  gid?: number
}

type SortKey = 'name' | 'size' | 'type' | 'mtime' | 'mode' | 'owner'

// Format tanggal seperti WinSCP: 07/12/2026 14:33:21.
const fmtStamp = (ms: number) => {
  if (!ms) return ''
  const d = new Date(ms)
  const z = (x: number) => String(x).padStart(2, '0')
  return `${z(d.getDate())}/${z(d.getMonth() + 1)}/${d.getFullYear()} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`
}

const typeOf = (e: PaneEntry) => {
  if (e.dir) return 'Folder'
  const m = /\.([^.]+)$/.exec(e.name)
  return m ? `Berkas ${m[1]!.toUpperCase()}` : 'Berkas'
}

// MIME untuk seret antarpanel.
export const DRAG_MIME = 'application/x-dashboard-fm'

// Panel asal seretan yang sedang berjalan (null = tidak ada / dari luar aplikasi). Saat dragover data seret tidak bisa dibaca,
// jadi panel asal tidak boleh menyala sebagai tujuan.
let dragSide: Side | null = null
// Nama yang sedang diseret (untuk menolak folder yang ikut diseret sebagai tujuan di panel yang sama).
let dragNames: string[] = []

export interface PaneProps {
  side: Side
  title: ReactNode
  active: boolean
  path: string
  pathInput: string
  canUp: boolean
  entries: PaneEntry[]
  sel: Set<string>
  busy: string | null
  // Elemen tambahan di kiri baris path (mis. pilihan drive).
  lead?: ReactNode
  onFocus: () => void
  onSel: (next: Set<string>) => void
  onOpen: (e: PaneEntry) => void
  onUp: () => void
  onHome: () => void
  onReload: () => void
  onPathInput: (v: string) => void
  onPathSubmit: (v: string) => void
  onKey: (e: KeyboardEvent) => void
  // Seret dari panel lain (nama-nama di panel asal) atau dari Explorer (path lokal).
  // into: dilepas di baris folder (nama folder di panel ini, '..' = folder induk); tanpa into = folder yang sedang dibuka.
  onDropFrom: (from: Side, names: string[], into?: string) => void
  onDropFiles?: (paths: string[], into?: string) => void
  // Seret di panel yang sama ke baris folder (atau '..'): pindahkan ke folder itu.
  onMoveInto: (names: string[], into: string) => void
  // Nama yang sedang dipotong (Ctrl+X) di folder ini: ditampilkan redup.
  cut?: string[]
  // Klik kanan: en = baris yang diklik (sudah ikut terpilih), null = ruang kosong daftar.
  onContext?: (x: number, y: number, en: PaneEntry | null) => void
}

export function FilePane(p: PaneProps) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'name', desc: false })
  const [anchor, setAnchor] = useState<string | null>(null)
  const [dropping, setDropping] = useState(false)
  // Baris folder yang sedang jadi tujuan seret ('..' = folder induk).
  const [dropRow, setDropRow] = useState<string | null>(null)
  // Kolom path: breadcrumb yang bisa diklik; berubah jadi kolom teks saat ruang kosongnya diklik.
  const [editing, setEditing] = useState(false)
  const crumbsRef = useRef<HTMLDivElement>(null)
  // dragenter/dragleave juga terpicu di setiap elemen anak; hitung kedalamannya agar penanda tidak berkedip atau tertinggal.
  const depth = useRef(0)
  const resetDrop = () => {
    depth.current = 0
    setDropping(false)
    setDropRow(null)
  }

  // Seret dibatalkan (Esc, dilepas di luar panel, atau keluar jendela): pastikan penanda hilang.
  useEffect(() => {
    const end = () => {
      dragSide = null
      dragNames = []
      resetDrop()
    }
    const leaveWindow = (e: globalThis.DragEvent) => {
      if (e.relatedTarget === null) resetDrop()
    }
    window.addEventListener('dragend', end)
    window.addEventListener('drop', end)
    document.addEventListener('dragleave', leaveWindow)
    return () => {
      window.removeEventListener('dragend', end)
      window.removeEventListener('drop', end)
      document.removeEventListener('dragleave', leaveWindow)
    }
  }, [])

  const rows = useMemo(() => {
    const val = (e: PaneEntry): string | number => {
      switch (sort.key) {
        case 'size':
          return e.size
        case 'mtime':
          return e.mtime
        case 'type':
          return typeOf(e)
        case 'mode':
          return e.mode ?? ''
        case 'owner':
          return e.owner ?? ''
        default:
          return e.name
      }
    }
    const list = [...p.entries]
    list.sort((a, b) => {
      if (a.dir !== b.dir) return a.dir ? -1 : 1
      const x = val(a)
      const y = val(b)
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' })
      return (sort.desc ? -c : c) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    })
    return list
  }, [p.entries, sort])

  const total = p.entries.reduce((n, e) => n + (e.dir ? 0 : e.size), 0)
  const selSize = p.entries.reduce((n, e) => n + (p.sel.has(e.name) && !e.dir ? e.size : 0), 0)

  const click = (e: MouseEvent, name: string) => {
    p.onFocus()
    if (e.shiftKey && anchor) {
      const names = rows.map((r) => r.name)
      const [a, b] = [names.indexOf(anchor), names.indexOf(name)].sort((x, y) => x - y)
      if (a >= 0 && b >= 0) return p.onSel(new Set([...(e.ctrlKey ? p.sel : []), ...names.slice(a, b + 1)]))
    }
    setAnchor(name)
    if (e.ctrlKey || e.metaKey) {
      const n = new Set(p.sel)
      if (n.has(name)) n.delete(name)
      else n.add(name)
      p.onSel(n)
    } else p.onSel(new Set([name]))
  }

  const head = (key: SortKey, label: string, cls = '') => (
    <th className={cls} onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : false }))} aria-sort={sort.key === key ? (sort.desc ? 'descending' : 'ascending') : undefined}>
      <span className="fm2-th">
        {label}
        {sort.key === key && (sort.desc ? <ArrowDown /> : <ArrowUp />)}
      </span>
    </th>
  )

  const onDragStart = (e: DragEvent, name: string) => {
    const names = p.sel.has(name) ? [...p.sel] : [name]
    if (!p.sel.has(name)) p.onSel(new Set([name]))
    e.dataTransfer.setData(DRAG_MIME, JSON.stringify({ side: p.side, names }))
    e.dataTransfer.effectAllowed = 'copyMove'
    dragSide = p.side
    dragNames = names
  }

  // Baris folder sebagai tujuan: dari panel ini (pindah; bukan folder yang ikut diseret), dari panel seberang, atau dari Explorer.
  const rowAccepts = (e: DragEvent, name: string) => {
    const t = e.dataTransfer.types
    if (t.includes(DRAG_MIME)) return dragSide !== p.side || !dragNames.includes(name)
    return t.includes('Files') && dragSide === null && !!p.onDropFiles
  }

  const rowDrag = (name: string) => ({
    onDragOver: (e: DragEvent) => {
      if (!rowAccepts(e, name)) {
        // Tetap di panel yang sama: bukan tujuan yang sah (panel sendiri tidak menerima seretan dari dirinya).
        if (dropRow === name) setDropRow(null)
        return
      }
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = dragSide === p.side ? 'move' : 'copy'
      if (dropRow !== name) setDropRow(name)
    },
    onDragLeave: (e: DragEvent) => {
      if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setDropRow((r) => (r === name ? null : r))
    },
    onDrop: (e: DragEvent) => {
      if (!rowAccepts(e, name)) return
      e.preventDefault()
      e.stopPropagation()
      const same = dragSide === p.side
      dragSide = null
      dragNames = []
      resetDrop()
      const raw = e.dataTransfer.getData(DRAG_MIME)
      if (raw) {
        try {
          const d = JSON.parse(raw) as { side: Side; names: string[] }
          if (!Array.isArray(d.names) || d.names.length === 0) return
          if (same) p.onMoveInto(d.names, name)
          else p.onDropFrom(d.side, d.names, name)
        } catch {
          /* data seret tidak dikenal */
        }
        return
      }
      const paths = [...e.dataTransfer.files].map((f) => window.api.files.pathFor(f)).filter(Boolean)
      if (paths.length) p.onDropFiles?.(paths, name)
    }
  })

  const accepts = (e: DragEvent) => {
    const t = e.dataTransfer.types
    // Dari panel seberang, atau berkas dari Explorer (hanya ke panel server).
    if (t.includes(DRAG_MIME)) return dragSide !== p.side
    return t.includes('Files') && dragSide === null && !!p.onDropFiles
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    resetDrop()
    dragSide = null
    const raw = e.dataTransfer.getData(DRAG_MIME)
    if (raw) {
      try {
        const d = JSON.parse(raw) as { side: Side; names: string[] }
        if (d.side !== p.side && Array.isArray(d.names) && d.names.length) p.onDropFrom(d.side, d.names)
      } catch {
        /* data seret tidak dikenal */
      }
      return
    }
    if (p.onDropFiles) {
      const paths = [...e.dataTransfer.files].map((f) => window.api.files.pathFor(f)).filter(Boolean)
      if (paths.length) p.onDropFiles(paths)
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const v = p.pathInput.trim()
    setEditing(false)
    if (v && v !== p.path) p.onPathSubmit(v)
  }

  const remote = p.side === 'remote'
  const crumbs = useMemo(() => (remote ? breadcrumbs(p.path) : localCrumbs(p.path)), [remote, p.path])
  // Path panjang: tampilkan ujungnya (folder yang sedang dibuka).
  useLayoutEffect(() => {
    const el = crumbsRef.current
    if (el) el.scrollLeft = el.scrollWidth
  }, [crumbs, editing])

  // Klik kanan di baris: pilih baris itu bila belum terpilih, lalu buka menu untuk pilihan.
  const rowContext = (e: MouseEvent, en: PaneEntry) => {
    e.preventDefault()
    e.stopPropagation()
    p.onFocus()
    if (!p.sel.has(en.name)) {
      setAnchor(en.name)
      p.onSel(new Set([en.name]))
    }
    p.onContext?.(e.clientX, e.clientY, en)
  }
  const cols = remote ? 5 : 4

  return (
    <section
      className={`fm2-pane ${p.active ? 'active' : ''} ${dropping ? 'dropping' : ''}`}
      onMouseDown={p.onFocus}
      onDragEnter={(e) => {
        if (!accepts(e)) return
        depth.current++
        setDropping(true)
      }}
      onDragOver={(e) => {
        if (!accepts(e)) {
          e.dataTransfer.dropEffect = 'none'
          return
        }
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
      }}
      onDragLeave={() => {
        if (depth.current === 0) return
        depth.current--
        if (depth.current === 0) setDropping(false)
      }}
      onDrop={onDrop}
    >
      {dropping && !dropRow && (
        <div className="fm2-drop" aria-hidden="true">
          <span>
            {remote ? 'Lepas untuk mengunggah ke' : 'Lepas untuk mengunduh ke'}
            <b className="mono">{p.path}</b>
          </span>
        </div>
      )}
      <div className="fm2-title">
        {p.title}
        <span className="fm2-count muted">{p.entries.length} item</span>
      </div>
      <form className="fm2-pathbar" onSubmit={submit}>
        {p.lead}
        <button type="button" className="icon-only" onClick={p.onUp} disabled={!p.canUp} title="Naik satu folder (Backspace)" aria-label="Naik satu folder">
          <CornerLeftUp />
        </button>
        <button type="button" className="icon-only" onClick={p.onHome} title="Folder home" aria-label="Folder home">
          <Home />
        </button>
        <button type="button" className="icon-only" onClick={p.onReload} title="Muat ulang (Ctrl+R)" aria-label="Muat ulang">
          <RefreshCw />
        </button>
        {editing ? (
          <input
            className="mono"
            value={p.pathInput}
            onChange={(e) => p.onPathInput(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={() => {
              setEditing(false)
              p.onPathInput(p.path)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                e.currentTarget.blur()
              }
            }}
            autoFocus
            aria-label={`Path ${remote ? 'server' : 'lokal'}`}
            spellCheck={false}
          />
        ) : (
          // Breadcrumb: arahkan kursor ke nama folder lalu klik untuk langsung membukanya; klik ruang kosong untuk mengetik path.
          <div
            ref={crumbsRef}
            className="fm2-crumbs mono"
            role="navigation"
            aria-label={`Path ${remote ? 'server' : 'lokal'}`}
            title="Klik nama folder untuk membukanya · klik ruang kosong untuk mengetik path"
            onClick={() => {
              p.onPathInput(p.path)
              setEditing(true)
            }}
          >
            {crumbs.map((c, i) => (
              <Fragment key={c.path}>
                {i > 0 && !(remote && i === 1) && <span className="fm2-sep">{remote ? '/' : '\\'}</span>}
                <button
                  type="button"
                  className={`fm2-crumb ${i === crumbs.length - 1 ? 'cur' : ''}`}
                  title={c.path}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (c.path !== p.path) p.onPathSubmit(c.path)
                  }}
                >
                  {c.label}
                </button>
              </Fragment>
            ))}
          </div>
        )}
      </form>
      <div
        className="fm2-table"
        tabIndex={0}
        onKeyDown={p.onKey}
        onFocus={p.onFocus}
        onContextMenu={(e) => {
          e.preventDefault()
          p.onFocus()
          p.onSel(new Set())
          p.onContext?.(e.clientX, e.clientY, null)
        }}
        aria-label={remote ? 'Daftar berkas server' : 'Daftar berkas lokal'}>
        <table>
          <thead>
            <tr>
              {head('name', 'Nama', 'fm2-name')}
              {head('size', 'Ukuran', 'num')}
              {remote ? null : head('type', 'Jenis')}
              {head('mtime', 'Diubah')}
              {remote && head('mode', 'Izin')}
              {remote && head('owner', 'Owner')}
            </tr>
          </thead>
          <tbody>
            {p.canUp && (
              <tr onDoubleClick={p.onUp} onClick={() => p.onSel(new Set())} className={dropRow === '..' ? 'drop-into' : ''} {...rowDrag('..')}>
                <td colSpan={cols}>
                  <span className="fm2-cell">
                    <CornerLeftUp className="ico-dir" /> ..
                  </span>
                </td>
              </tr>
            )}
            {rows.map((en) => (
              <tr
                key={en.name}
                className={`${p.sel.has(en.name) ? 'selected' : ''} ${dropRow === en.name ? 'drop-into' : ''} ${p.cut?.includes(en.name) ? 'cut' : ''}`}
                title={dropRow === en.name ? (dragSide === p.side ? `Pindahkan ke ${en.name}` : `Lepas ke folder ${en.name}`) : undefined}
                {...(en.dir ? rowDrag(en.name) : {})}
                onClick={(e) => click(e, en.name)}
                onDoubleClick={() => p.onOpen(en)}
                onContextMenu={(e) => rowContext(e, en)}
                draggable
                onDragStart={(e) => onDragStart(e, en.name)}
                onDragEnd={() => {
                  dragSide = null
                  dragNames = []
                }}
              >
                <td className="fm2-name">
                  <span className="fm2-cell" title={en.name}>
                    {en.dir ? <Folder className="ico-dir" /> : en.link ? <Link2 /> : <File />}
                    <span className="fm2-label">{en.name}</span>
                  </span>
                </td>
                <td className="num muted">{en.dir ? '' : fmtSize(en.size)}</td>
                {!remote && <td className="muted">{typeOf(en)}</td>}
                <td className="muted nowrap">{fmtStamp(en.mtime)}</td>
                {remote && <td className="mono muted">{en.mode}</td>}
                {remote && (
                  <td className="muted nowrap" title={`uid ${en.uid} · gid ${en.gid}`}>
                    {en.owner}:{en.group}
                  </td>
                )}
              </tr>
            ))}
            {p.entries.length === 0 && (
              <tr>
                <td colSpan={cols} className="muted center-cell">
                  Folder kosong.{remote ? ' Seret berkas ke sini untuk mengunggah.' : ''}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="fm2-status muted small" role="status">
        {p.busy ?? `${fmtSize(selSize)} dari ${fmtSize(total)} · ${p.sel.size} dari ${p.entries.length} dipilih`}
      </div>
    </section>
  )
}
