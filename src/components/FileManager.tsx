// File manager dua panel seperti WinSCP: kiri folder lokal, kanan folder server.
// Transfer lewat seret baris dari satu panel ke panel lain (juga dari Explorer ke panel server); lepas di baris folder
// = langsung ke folder itu. Seret ke baris folder di panel yang sama = pindahkan ke folder itu.
// Transfer berjalan di belakang; progresnya tampil di antrean di bawah, dan panel tujuan dimuat ulang saat selesai.
import {
  ClipboardCopy,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  FilePlus,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Monitor,
  RefreshCw,
  Scissors,
  Server,
  Shield,
  SquarePen,
  SquareTerminal,
  TextCursorInput,
  Trash2,
  Upload,
  UserCog
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { ErrorCode, LocalEntry, SftpEntry, SftpSession, TransferSummary } from '../../shared/types'
import { baseName, joinPath, parentPath } from '../lib/paths'
import type { FmTarget } from '../../shared/types'
import { useStore } from '../store'
import { ContextMenu, type MenuItem } from './ContextMenu'
import { FilePane, type PaneEntry, type Side } from './FilePane'
import { TransferQueue } from './TransferQueue'

type Phase = 'connecting' | 'creds' | 'ready' | 'failed'
interface Err {
  code: ErrorCode
  message: string
}

const EVENTS_POLL_MS = 2000

// Folder terakhir: server per login (user@host:port), lokal satu untuk semua; disimpan di komputer ini.
const lastDirKey = (label: string) => `fm.lastDir.${label}`
const LOCAL_DIR_KEY = 'fm.localDir'
const readKey = (k: string): string | null => {
  try {
    return localStorage.getItem(k)
  } catch {
    return null
  }
}
const writeKey = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v)
  } catch {
    /* penyimpanan tidak tersedia: abaikan */
  }
}

// Path lokal Windows.
const joinLocal = (dir: string, name: string) => (/[\\/]$/.test(dir) ? dir : `${dir}\\`) + name

const listOf = (names: string[]) => `${names.slice(0, 10).join('\n')}${names.length > 10 ? `\n… dan ${names.length - 10} lainnya` : ''}`

// Dirender sebagai isi jendela file manager tersendiri (lihat FmWindow); Tutup = tutup jendelanya.
export function FileManager({ target }: { target: FmTarget }) {
  const showToast = useStore((s) => s.showToast)
  const askText = useStore((s) => s.askText)

  const [phase, setPhase] = useState<Phase>(target.forceCreds ? 'creds' : 'connecting')
  const [error, setError] = useState<Err | null>(null)
  const [session, setSession] = useState<SftpSession | null>(null)
  const sidRef = useRef<string | null>(null)
  const labelRef = useRef('')
  const closedRef = useRef(false)
  const [creds, setCreds] = useState({ username: '', password: '', privateKeyPath: '', passphrase: '', save: true })
  const [active, setActive] = useState<Side>('remote')
  const [notice, setNotice] = useState<string | null>(null)
  // Papan klip file manager (hanya di jendela ini).
  const [clip, setClip] = useState<{ side: Side; dir: string; names: string[]; cut: boolean } | null>(null)
  // Menu klik kanan: entry = baris yang diklik kanan (null = ruang kosong daftar).
  const [menu, setMenu] = useState<{ x: number; y: number; side: Side; entry: PaneEntry | null } | null>(null)
  const closeMenu = useCallback(() => setMenu(null), [])
  const copyText = useStore((s) => s.copy)

  // Panel server (kanan).
  const [dir, setDir] = useState('/')
  const [entries, setEntries] = useState<SftpEntry[]>([])
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState<string | null>(null)
  const [pathInput, setPathInput] = useState('/')

  // Panel lokal (kiri).
  const [ldir, setLdir] = useState('')
  const [lparent, setLparent] = useState<string | null>(null)
  const [lentries, setLentries] = useState<LocalEntry[]>([])
  const [lsel, setLsel] = useState<Set<string>>(new Set())
  const [lbusy, setLbusy] = useState<string | null>(null)
  const [lpathInput, setLpathInput] = useState('')
  const [drives, setDrives] = useState<string[]>([])
  const [home, setHome] = useState('')

  // ---- koneksi ----
  const connect = useCallback(
    async (withCreds: boolean) => {
      setPhase('connecting')
      setError(null)
      const manual = withCreds
        ? {
            username: creds.username || undefined,
            password: creds.password || undefined,
            privateKeyPath: creds.privateKeyPath || undefined,
            passphrase: creds.passphrase || undefined,
            save: creds.save
          }
        : {}
      const r = await window.api.sftp.connect({ hostId: target.hostId, host: target.host, port: target.port, label: target.label, ...manual })
      if (!r.ok) {
        setError({ code: r.code, message: r.message })
        setPhase(r.code === 'NEED_CREDS' || r.code === 'SSH_AUTH' ? 'creds' : 'failed')
        return
      }
      if (closedRef.current) {
        void window.api.sftp.disconnect(r.data.sid) // dialog sudah ditutup selagi menyambung
        return
      }
      sidRef.current = r.data.sid
      setSession(r.data)
      setPhase('ready')
      setCreds((c) => ({ ...c, password: '', passphrase: '' }))
      labelRef.current = r.data.label
      // Buka folder terakhir; bila sudah tidak ada atau tidak bisa dibaca, kembali ke home.
      const last = readKey(lastDirKey(r.data.label))
      if (!(last && last !== r.data.home && (await load(r.data.sid, last, true)))) await load(r.data.sid, r.data.home)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [creds, target]
  )

  useEffect(() => {
    closedRef.current = false
    if (!target.forceCreds) void connect(false)
    return () => {
      closedRef.current = true
      if (sidRef.current) void window.api.sftp.disconnect(sidRef.current)
      sidRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---- daftar berkas server ----
  const load = useCallback(
    // quiet: galat selain sesi habis tidak ditampilkan (dipakai saat mencoba membuka folder terakhir).
    async (sid: string, path: string, quiet = false, keepSel = false): Promise<boolean> => {
      setBusy('Memuat…')
      const r = await window.api.sftp.list(sid, path)
      setBusy(null)
      if (!r.ok) {
        if (r.code === 'NO_SESSION') {
          setError({ code: r.code, message: r.message })
          setPhase('failed')
        } else if (!quiet) showToast(r.message)
        return false
      }
      if (labelRef.current) writeKey(lastDirKey(labelRef.current), r.data.path)
      setDir(r.data.path)
      setPathInput(r.data.path)
      setEntries(r.data.entries)
      setSel((s) => (keepSel ? new Set([...s].filter((n) => r.data.entries.some((e) => e.name === n))) : new Set()))
      return true
    },
    [showToast]
  )

  // ---- daftar berkas lokal ----
  const loadLocal = useCallback(
    async (path?: string, quiet = false, keepSel = false): Promise<boolean> => {
      setLbusy('Memuat…')
      const r = await window.api.local.list(path)
      setLbusy(null)
      if (!r.ok) {
        if (!quiet) showToast(r.message)
        return false
      }
      writeKey(LOCAL_DIR_KEY, r.data.path)
      setLdir(r.data.path)
      setLparent(r.data.parent)
      setLpathInput(r.data.path)
      setLentries(r.data.entries)
      setLsel((s) => (keepSel ? new Set([...s].filter((n) => r.data.entries.some((e) => e.name === n))) : new Set()))
      return true
    },
    [showToast]
  )

  useEffect(() => {
    void window.api.local.drives().then((r) => {
      if (r.ok) {
        setDrives(r.data.drives)
        setHome(r.data.home)
      }
    })
    const last = readKey(LOCAL_DIR_KEY)
    void (async () => {
      if (!(last && (await loadLocal(last, true)))) await loadLocal()
    })()
  }, [loadLocal])

  const sid = session?.sid ?? ''
  const reload = () => load(sid, dir, false, true)
  const reloadLocal = () => loadLocal(ldir, false, true)
  // Untuk antrean transfer: muat ulang folder server setelah hasil edit tersimpan.
  const reloadRef = useRef(reload)
  reloadRef.current = reload

  // Hasil unggah-balik dari "Edit di VS Code".
  useEffect(() => {
    if (phase !== 'ready' || !sid) return
    const t = setInterval(async () => {
      const r = await window.api.sftp.events(sid)
      if (!r.ok) return
      for (const ev of r.data) showToast(ev.ok ? `Tersimpan ke server: ${baseName(ev.path)}` : `Gagal menyimpan ${baseName(ev.path)}: ${ev.error ?? ''}`)
    }, EVENTS_POLL_MS)
    return () => clearInterval(t)
  }, [phase, sid, showToast])

  // ---- seleksi ----
  const byName = useMemo(() => new Map(entries.map((e) => [e.name, e])), [entries])
  const lbyName = useMemo(() => new Map(lentries.map((e) => [e.name, e])), [lentries])
  const selected = useMemo(() => [...sel].map((n) => byName.get(n)).filter((e): e is SftpEntry => !!e), [sel, byName])
  const lselected = useMemo(() => [...lsel].map((n) => lbyName.get(n)).filter((e): e is LocalEntry => !!e), [lsel, lbyName])
  const one = selected.length === 1 ? selected[0]! : null
  const lone = lselected.length === 1 ? lselected[0]! : null

  // ---- aksi umum ----
  const run = async (label: string, fn: () => Promise<{ ok: true } | { ok: false; message: string }>, okMsg?: string, local = false) => {
    ;(local ? setLbusy : setBusy)(label)
    const r = await fn()
    ;(local ? setLbusy : setBusy)(null)
    if (!r.ok) {
      showToast(r.message)
      return false
    }
    if (okMsg) showToast(okMsg)
    return true
  }

  const report = (what: string, r: TransferSummary) => {
    if (r.done.length) showToast(`${r.done.length} berkas ${what}`)
    else if (!r.failed.length) showToast(`Tidak ada berkas yang ${what}`)
    if (r.failed.length) setNotice(`Gagal ${what}: ${r.failed.map((f) => `${f.name} (${f.error})`).join('; ')}`)
  }

  // Folder tujuan seret: folder yang dibuka, subfolder (baris folder), atau induknya ('..').
  const remoteInto = (into?: string) => (!into ? dir : into === '..' ? parentPath(dir) : joinPath(dir, into))
  const localInto = (into?: string) => (!into ? ldir : into === '..' ? (lparent ?? ldir) : joinLocal(ldir, into))

  // Nama yang sudah ada di folder tujuan (untuk konfirmasi timpa). Folder yang sedang dibuka memakai daftar yang sudah dimuat.
  const remoteNames = async (to: string): Promise<Set<string>> => {
    if (to === dir) return new Set(byName.keys())
    const r = await window.api.sftp.list(sid, to)
    return new Set(r.ok ? r.data.entries.map((e) => e.name) : [])
  }
  const localNames = async (to: string): Promise<Set<string>> => {
    if (to === ldir) return new Set(lbyName.keys())
    const r = await window.api.local.list(to)
    return new Set(r.ok ? r.data.entries.map((e) => e.name) : [])
  }

  // ---- transfer ----
  // Hasil true bila semua berkas berhasil (dipakai Potong+Tempel antarpanel untuk menghapus sumbernya).
  const uploadPaths = async (paths: string[], into?: string): Promise<boolean> => {
    if (!sid || paths.length === 0) return false
    const to = remoteInto(into)
    const have = await remoteNames(to)
    const clash = paths.map((p) => p.split(/[\\/]/).pop() ?? p).filter((n) => have.has(n))
    if (clash.length && !window.confirm(`Sudah ada di ${to} dan akan ditimpa:\n\n${listOf(clash)}\n\nLanjutkan?`)) return false
    setNotice(null)
    const r = await window.api.sftp.upload(sid, to, paths)
    if (!r.ok) {
      showToast(r.message)
      return false
    }
    report('diunggah', r.data)
    await load(sid, dir, true, true)
    return r.data.failed.length === 0
  }

  const uploadNames = (names: string[], into?: string) => uploadPaths(names.map((n) => joinLocal(ldir, n)), into)

  // from: folder server asal (bawaan folder yang dibuka; Tempel bisa dari folder lain).
  const downloadNames = async (names: string[], into?: string, from = dir): Promise<boolean> => {
    if (!sid || names.length === 0 || !ldir) return false
    const to = localInto(into)
    const have = await localNames(to)
    const clash = names.filter((n) => have.has(n))
    if (clash.length && !window.confirm(`Sudah ada di ${to} dan akan ditimpa:\n\n${listOf(clash)}\n\nLanjutkan?`)) return false
    setNotice(null)
    const r = await window.api.sftp.downloadTo(
      sid,
      names.map((n) => joinPath(from, n)),
      to
    )
    if (!r.ok) {
      showToast(r.message)
      return false
    }
    report('diunduh', r.data)
    await loadLocal(ldir, true, true)
    return r.data.failed.length === 0
  }

  const itemsLabel = (names: string[]) => (names.length === 1 ? `"${names[0]}"` : `${names.length} item`)

  // Pindahkan ke folder lain di panel yang sama (seret ke baris folder, atau Potong+Tempel). from: folder asal.
  const moveLocal = async (names: string[], into?: string, from = ldir): Promise<boolean> => {
    const to = localInto(into)
    if (!ldir || to.toLowerCase() === from.toLowerCase()) return false
    const ok = await run('Memindahkan…', () => window.api.local.move(names.map((n) => joinLocal(from, n)), to), `${itemsLabel(names)} dipindahkan ke ${baseName(to.replace(/\\/g, '/'))}`, true)
    if (ok) setLsel(new Set())
    await reloadLocal()
    return ok
  }

  const moveRemote = async (names: string[], into?: string, from = dir): Promise<boolean> => {
    const to = remoteInto(into)
    if (!sid || to === from) return false
    const have = await remoteNames(to)
    const clash = names.filter((n) => have.has(n))
    if (clash.length) {
      showToast(`Sudah ada di ${to}: ${clash.slice(0, 3).join(', ')}${clash.length > 3 ? '…' : ''}`)
      return false
    }
    let moved = 0
    for (const n of names) {
      if (!(await run('Memindahkan…', () => window.api.sftp.rename(sid, joinPath(from, n), joinPath(to, n))))) break
      moved++
    }
    if (moved) showToast(`${moved === 1 ? `"${names[0]}"` : `${moved} item`} dipindahkan ke ${baseName(to)}`)
    setSel(new Set())
    await reload()
    return moved === names.length
  }

  // ---- salin / potong / tempel (Ctrl+C, Ctrl+X, Ctrl+V) ----
  // Panel yang sama: salin = gandakan, potong = pindahkan. Antarpanel: salin = unggah/unduh, potong = transfer lalu
  // hapus sumbernya (lokal ke Recycle Bin) bila semua berhasil. Tempel ke folder yang sedang dibuka di panel aktif.
  const putClip = (cut: boolean, side: Side = active) => {
    const names = [...(side === 'local' ? lsel : sel)]
    if (names.length === 0) return
    setClip({ side, dir: side === 'local' ? ldir : dir, names, cut })
    showToast(`${itemsLabel(names)} ${cut ? 'dipotong' : 'disalin'} · Ctrl+V di folder tujuan untuk menempel`)
  }

  const paste = async (side: Side = active) => {
    if (!clip || !sid) return
    const { names, cut, dir: from } = clip
    if (clip.side === side) {
      if (cut) {
        if (await (side === 'local' ? moveLocal(names, undefined, from) : moveRemote(names, undefined, from))) setClip(null)
        return
      }
      const ok =
        side === 'local'
          ? await run('Menyalin…', () => window.api.local.copy(names.map((n) => joinLocal(from, n)), ldir), `${itemsLabel(names)} disalin`, true)
          : await run('Menyalin di server…', () => window.api.sftp.copy(sid, names.map((n) => joinPath(from, n)), dir), `${itemsLabel(names)} disalin`)
      if (ok) await (side === 'local' ? reloadLocal() : reload())
      return
    }
    // Antarpanel.
    const done = clip.side === 'local' ? await uploadPaths(names.map((n) => joinLocal(from, n))) : await downloadNames(names, undefined, from)
    if (!cut || !done) return
    const removed =
      clip.side === 'local'
        ? await run('Menghapus sumber…', () => window.api.local.trash(names.map((n) => joinLocal(from, n))), undefined, true)
        : await run('Menghapus sumber…', () => window.api.sftp.remove(sid, names.map((n) => joinPath(from, n))))
    if (removed) {
      setClip(null)
      showToast(`${itemsLabel(names)} dipindahkan${clip.side === 'local' ? ' (sumber lokal ke Recycle Bin)' : ''}`)
    }
    await (clip.side === 'local' ? reloadLocal() : reload())
  }

  // ---- aksi server ----
  // Terminal SSH (Windows Terminal) ke server ini, langsung di folder yang dibuka (atau folder yang diklik kanan).
  const openTerminal = async (path = dir) => {
    const r = await window.api.terminal.open({ hostId: target.hostId, host: target.host, port: target.port, label: target.label, cwd: path })
    if (!r.ok) return showToast(r.code === 'NEED_CREDS' ? 'Kredensial server ini belum tersimpan di vault. Buka terminal dari halaman Server untuk mengisinya.' : r.message)
    showToast(r.data.auto ? `Terminal dibuka di ${path}` : `Terminal dibuka di ${path}. Masukkan password di terminal.`)
  }

  const openRemote = (en: PaneEntry) => {
    if (en.dir) void load(sid, joinPath(dir, en.name))
    else void edit(en)
  }

  const edit = async (en: PaneEntry | null = one) => {
    if (!en || en.dir) return
    setBusy('Membuka di VS Code…')
    const r = await window.api.sftp.edit(sid, joinPath(dir, en.name))
    setBusy(null)
    showToast(r.ok ? 'Dibuka di VS Code. Setiap simpan diunggah otomatis.' : r.message)
  }

  const chmod = async () => {
    if (selected.length === 0) return
    const mode = (await askText(`Mode (oktal) untuk ${selected.length === 1 ? `"${selected[0]!.name}"` : `${selected.length} item`}`, selected[0]!.mode.slice(-3), 'Terapkan'))?.trim()
    if (!mode) return
    let ok = true
    for (const en of selected) ok = (await run('Mengubah izin…', () => window.api.sftp.chmod(sid, joinPath(dir, en.name), mode))) && ok
    if (ok) showToast('Izin diubah')
    await reload()
  }

  // Format "owner:grup"; salah satu boleh dikosongkan (mis. ":www-data" hanya mengubah grup).
  const chown = async () => {
    if (selected.length === 0) return
    const first = selected[0]!
    const text = (
      await askText(`Owner:grup untuk ${selected.length === 1 ? `"${first.name}"` : `${selected.length} item`} (mis. www-data:www-data)`, `${first.owner}:${first.group}`, 'Terapkan')
    )?.trim()
    if (!text) return
    const [o = '', g = '', ...rest] = text.split(':')
    if (rest.length > 0) return void showToast('Format: owner:grup')
    let ok = true
    for (const en of selected) {
      const owner = o.trim() === en.owner ? '' : o.trim()
      const group = g.trim() === en.group ? '' : g.trim()
      if (owner === '' && group === '') continue
      ok = (await run('Mengubah owner…', () => window.api.sftp.chown(sid, joinPath(dir, en.name), owner, group))) && ok
    }
    if (ok) showToast('Owner diubah')
    await reload()
  }

  const newFile = async () => {
    const name = (await askText('Nama berkas baru di server', '', 'Buat'))?.trim()
    if (name && (await run('Membuat berkas…', () => window.api.sftp.touch(sid, joinPath(dir, name))))) await reload()
  }

  // ---- aksi lokal ----
  const openLocal = async (en: PaneEntry) => {
    if (en.dir) return void loadLocal(joinLocal(ldir, en.name))
    const r = await window.api.local.open(joinLocal(ldir, en.name))
    if (!r.ok) showToast(r.message)
  }

  // ---- aksi untuk panel aktif ----
  const newFolder = async () => {
    const where = active === 'local' ? 'lokal' : 'server'
    const name = (await askText(`Nama folder baru (${where})`, '', 'Buat'))?.trim()
    if (!name) return
    if (active === 'local') {
      if (await run('Membuat folder…', () => window.api.local.mkdir(joinLocal(ldir, name)), undefined, true)) await reloadLocal()
    } else if (await run('Membuat folder…', () => window.api.sftp.mkdir(sid, joinPath(dir, name)))) await reload()
  }

  const rename = async () => {
    const en = active === 'local' ? lone : one
    if (!en) return
    const name = (await askText(`Ganti nama "${en.name}"`, en.name, 'Ganti'))?.trim()
    if (!name || name === en.name) return
    if (active === 'local') {
      if (await run('Mengganti nama…', () => window.api.local.rename(joinLocal(ldir, en.name), name), undefined, true)) await reloadLocal()
      return
    }
    if (byName.has(name) && !window.confirm(`"${name}" sudah ada. Rename gagal bila tujuan sudah ada. Lanjutkan mencoba?`)) return
    if (await run('Mengganti nama…', () => window.api.sftp.rename(sid, joinPath(dir, en.name), joinPath(dir, name)))) await reload()
  }

  const remove = async () => {
    const list = active === 'local' ? lselected : selected
    if (list.length === 0) return
    const names = list.map((e) => e.name)
    const label = names.length === 1 ? `"${names[0]}"` : `${names.length} item`
    const hasDir = list.some((e) => e.dir)
    if (active === 'local') {
      if (!window.confirm(`Pindahkan ${label}${hasDir ? ' beserta isinya' : ''} ke Recycle Bin?`)) return
      await run('Menghapus…', () => window.api.local.trash(names.map((n) => joinLocal(ldir, n))), 'Dipindahkan ke Recycle Bin', true)
      return void reloadLocal()
    }
    if (!window.confirm(`Hapus ${label}${hasDir ? ' beserta seluruh isinya' : ''} dari server?\n\nTindakan ini tidak bisa dibatalkan.`)) return
    await run('Menghapus…', () => window.api.sftp.remove(sid, names.map((n) => joinPath(dir, n))), 'Dihapus')
    await reload()
  }

  // Pintasan ala WinSCP: Enter buka, Backspace naik, F2 ganti nama, F7 folder baru, Delete/F8 hapus, Ctrl+A pilih semua,
  // Ctrl+R muat ulang, Ctrl+C/Ctrl+X/Ctrl+V salin/potong/tempel, Tab pindah panel.
  const onKey = (side: Side) => (e: KeyboardEvent) => {
    const local = side === 'local'
    const list = local ? lentries : entries
    const selection = local ? lsel : sel
    const k = e.key
    const stop = () => {
      e.preventDefault()
      e.stopPropagation()
    }
    if (k === 'Tab') {
      stop()
      setActive(local ? 'remote' : 'local')
      document.querySelector<HTMLElement>(`.fm2-pane:nth-child(${local ? 2 : 1}) .fm2-table`)?.focus()
    } else if (k === 'Enter') {
      const en = list.find((x) => selection.has(x.name))
      if (!en) return
      stop()
      if (local) void openLocal(en)
      else openRemote(en)
    } else if (k === 'Backspace') {
      stop()
      if (local) void (lparent && loadLocal(lparent))
      else if (dir !== '/') void load(sid, parentPath(dir))
    } else if (k === 'F2') {
      stop()
      void rename()
    } else if (k === 'F7') {
      stop()
      void newFolder()
    } else if (k === 'Delete' || k === 'F8') {
      stop()
      void remove()
    } else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'a') {
      stop()
      ;(local ? setLsel : setSel)(new Set(list.map((x) => x.name)))
    } else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'r') {
      stop()
      void (local ? reloadLocal() : reload())
    } else if ((e.ctrlKey || e.metaKey) && (k.toLowerCase() === 'c' || k.toLowerCase() === 'x')) {
      stop()
      putClip(k.toLowerCase() === 'x', side)
    } else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'v') {
      stop()
      void paste(side)
    }
  }

  const forgetAndRetry = async () => {
    if (!window.confirm(`Lupakan host key ${target.hostId} dan sambung ulang?\n\nLakukan hanya jika server memang diganti/diinstal ulang.`)) return
    await window.api.vault.forgetHostKey(target.hostId)
    void connect(false)
  }

  const isLocal = active === 'local'
  const actSel = isLocal ? lselected : selected
  const actOne = isLocal ? lone : one
  const driveOf = (p: string) => (/^[a-z]:/i.test(p) ? `${p.slice(0, 2).toUpperCase()}\\` : '')

  // Isi menu klik kanan. Dibangun ulang setiap render, jadi aksi memakai seleksi dan panel aktif terbaru.
  const menuItems = (m: NonNullable<typeof menu>): MenuItem[] => {
    const local = m.side === 'local'
    const names = [...(local ? lsel : sel)]
    const here = local ? ldir : dir
    const pathOf = (n: string) => (local ? joinLocal(ldir, n) : joinPath(dir, n))
    const pasteItem: MenuItem = { label: 'Tempel', icon: <ClipboardPaste />, hint: 'Ctrl+V', disabled: !clip, run: () => void paste(m.side) }
    if (!m.entry || names.length === 0) {
      return [
        { label: 'Folder baru', icon: <FolderPlus />, hint: 'F7', run: () => void newFolder() },
        ...(local ? [] : [{ label: 'Berkas baru', icon: <FilePlus />, run: () => void newFile() }]),
        pasteItem,
        'sep',
        ...(local ? [] : [{ label: 'Buka terminal di sini', icon: <SquareTerminal />, run: () => void openTerminal() }]),
        { label: 'Muat ulang', icon: <RefreshCw />, hint: 'Ctrl+R', run: () => void (local ? reloadLocal() : reload()) },
        { label: 'Salin path folder ini', icon: <ClipboardCopy />, run: () => void copyText(here, 'Path disalin') }
      ]
    }
    const en = m.entry
    const single = names.length === 1
    const open: MenuItem[] = !single
      ? []
      : en.dir
        ? [{ label: 'Buka', icon: <FolderOpen />, hint: 'Enter', run: () => (local ? void openLocal(en) : openRemote(en)) }]
        : local
          ? [{ label: 'Buka', icon: <ExternalLink />, hint: 'Enter', run: () => void openLocal(en) }]
          : [{ label: 'Edit di VS Code', icon: <SquarePen />, hint: 'Enter', run: () => void edit(en) }]
    return [
      ...open,
      ...(!local && single && en.dir ? [{ label: 'Buka terminal di folder ini', icon: <SquareTerminal />, run: () => void openTerminal(joinPath(dir, en.name)) }] : []),
      local
        ? { label: 'Unggah ke server', icon: <Upload />, run: () => void uploadNames(names) }
        : { label: 'Unduh ke folder lokal', icon: <Download />, disabled: !ldir, run: () => void downloadNames(names) },
      'sep',
      { label: 'Salin', icon: <Copy />, hint: 'Ctrl+C', run: () => putClip(false, m.side) },
      { label: 'Potong', icon: <Scissors />, hint: 'Ctrl+X', run: () => putClip(true, m.side) },
      pasteItem,
      'sep',
      { label: 'Ganti nama', icon: <TextCursorInput />, hint: 'F2', disabled: !single, run: () => void rename() },
      ...(local
        ? []
        : [
            { label: 'chmod', icon: <Shield />, run: () => void chmod() },
            { label: 'Owner', icon: <UserCog />, run: () => void chown() }
          ]),
      { label: single ? 'Salin path' : `Salin ${names.length} path`, icon: <ClipboardCopy />, run: () => void copyText(names.map(pathOf).join('\n'), single ? 'Path disalin' : `${names.length} path disalin`) },
      'sep',
      { label: local ? 'Hapus ke Recycle Bin' : 'Hapus', icon: <Trash2 />, hint: 'Delete', danger: true, run: () => void remove() }
    ]
  }

  // ---- tampilan ----
  return (
    <div className="fm-window">
      <div className="modal fm fm2">
        <div className="actions">
          <h2 className="with-icon">
            <FolderOpen /> {target.label}
          </h2>
          {session && <span className="muted small">login sebagai {session.label.split('@')[0]}</span>}
          <span className="spacer" />
          {phase === 'ready' && (
            <button onClick={() => void openTerminal()} title={`Buka terminal SSH di ${dir}`}>
              <SquareTerminal /> Terminal
            </button>
          )}
          <button onClick={() => window.close()}>Tutup</button>
        </div>

        {phase === 'connecting' && <div className="empty">Menyambung ke {target.hostId}…</div>}

        {phase === 'failed' && (
          <div className="empty">
            <div className="notice err">{error?.message}</div>
            <div className="actions">
              {error?.code === 'SSH_HOSTKEY' && <button onClick={() => void forgetAndRetry()}>Lupakan host key &amp; coba lagi</button>}
              <button onClick={() => void connect(false)}>Coba lagi</button>
              <button onClick={() => setPhase('creds')}>Isi kredensial manual</button>
            </div>
          </div>
        )}

        {phase === 'creds' && (
          <form
            className="creds"
            onSubmit={(e) => {
              e.preventDefault()
              void connect(true)
            }}
          >
            <p className="hint">Kredensial untuk {target.hostId}. Kolom kosong memakai nilai tersimpan di vault.</p>
            {error && <div className="notice err">{error.message}</div>}
            <div className="grid4">
              <input placeholder="Username" value={creds.username} onChange={(e) => setCreds({ ...creds, username: e.target.value })} autoFocus autoComplete="off" aria-label="Username" />
              <input type="password" placeholder="Password" value={creds.password} onChange={(e) => setCreds({ ...creds, password: e.target.value })} autoComplete="new-password" aria-label="Password" />
              <input placeholder="Path private key (OpenSSH)" value={creds.privateKeyPath} onChange={(e) => setCreds({ ...creds, privateKeyPath: e.target.value })} aria-label="Path private key" />
              <input type="password" placeholder="Passphrase key" value={creds.passphrase} onChange={(e) => setCreds({ ...creds, passphrase: e.target.value })} autoComplete="new-password" aria-label="Passphrase" />
            </div>
            <label className="check">
              <input type="checkbox" checked={creds.save} onChange={(e) => setCreds({ ...creds, save: e.target.checked })} />
              Simpan ke vault bila login berhasil
            </label>
            <div className="actions">
              <span className="spacer" />
              <button type="submit" className="primary">
                Sambung
              </button>
            </div>
          </form>
        )}

        {phase === 'ready' && (
          <>
            <div className="actions fm-tools">
              <span className="fm-active muted small">
                {isLocal ? <Monitor /> : <Server />} {isLocal ? 'Lokal' : 'Server'}:
              </span>
              <button onClick={() => void newFolder()} title="Folder baru (F7)">
                <FolderPlus /> Folder
              </button>
              {!isLocal && (
                <button onClick={() => void newFile()}>
                  <FilePlus /> Berkas
                </button>
              )}
              {isLocal ? (
                <button onClick={() => lone && void openLocal(lone)} disabled={!lone || lone.dir} title="Buka dengan aplikasi bawaan Windows">
                  <ExternalLink /> Buka
                </button>
              ) : (
                <button onClick={() => void edit()} disabled={!one || one.dir} title="Buka di VS Code; setiap simpan diunggah otomatis">
                  <SquarePen /> Edit
                </button>
              )}
              <button onClick={() => putClip(false)} disabled={actSel.length === 0} title="Salin (Ctrl+C)">
                <Copy /> Salin
              </button>
              <button onClick={() => putClip(true)} disabled={actSel.length === 0} title="Potong (Ctrl+X)">
                <Scissors /> Potong
              </button>
              <button
                onClick={() => void paste()}
                disabled={!clip}
                title={clip ? `Tempel ${clip.names.length} item ke folder ${isLocal ? 'lokal' : 'server'} yang dibuka (Ctrl+V)` : 'Tempel (Ctrl+V)'}
              >
                <ClipboardPaste /> Tempel
              </button>
              <button onClick={() => void rename()} disabled={!actOne} title="Ganti nama (F2)">
                <TextCursorInput /> Ganti nama
              </button>
              {!isLocal && (
                <>
                  <button onClick={() => void chmod()} disabled={selected.length === 0}>
                    <Shield /> chmod
                  </button>
                  <button onClick={() => void chown()} disabled={selected.length === 0} title="Ubah owner dan grup (biasanya butuh hak root)">
                    <UserCog /> Owner
                  </button>
                </>
              )}
              <button onClick={() => void remove()} disabled={actSel.length === 0} title={isLocal ? 'Pindahkan ke Recycle Bin (Delete)' : 'Hapus dari server (Delete)'}>
                <Trash2 /> Hapus
              </button>
            </div>
            {/* Baris sendiri supaya posisinya sama baik panel Lokal (tombol lebih sedikit) maupun Server yang aktif. */}
            <p className="muted small fm-hint">Seret ke panel seberang untuk unggah/unduh · seret ke folder untuk memindahkan · Ctrl+C/X/V</p>

            {notice && (
              <div className="notice err fm-notice" role="alert">
                <span>{notice}</span>
                <button className="link-btn" onClick={() => setNotice(null)}>
                  Tutup
                </button>
              </div>
            )}

            <div className="fm2-panes">
              <FilePane
                side="local"
                title={
                  <span className="fm2-who">
                    <Monitor /> Lokal
                  </span>
                }
                active={isLocal}
                path={ldir}
                pathInput={lpathInput}
                canUp={lparent !== null}
                entries={lentries}
                sel={lsel}
                busy={lbusy}
                lead={
                  drives.length > 1 ? (
                    <label className="fm2-drive" title="Drive">
                      <HardDrive />
                      <select value={driveOf(ldir)} onChange={(e) => void loadLocal(e.target.value)} aria-label="Drive">
                        {!drives.includes(driveOf(ldir)) && <option value={driveOf(ldir)}>{driveOf(ldir) || '-'}</option>}
                        {drives.map((d) => (
                          <option key={d} value={d}>
                            {d.slice(0, 2)}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null
                }
                onFocus={() => setActive('local')}
                onSel={setLsel}
                onOpen={(en) => void openLocal(en)}
                onUp={() => void (lparent && loadLocal(lparent))}
                onHome={() => void loadLocal(home || undefined)}
                onReload={() => void reloadLocal()}
                onPathInput={setLpathInput}
                onPathSubmit={(v) => void loadLocal(v)}
                onKey={onKey('local')}
                onDropFrom={(_from, names, into) => void downloadNames(names, into)}
                onMoveInto={(names, into) => void moveLocal(names, into)}
                cut={clip?.cut && clip.side === 'local' && clip.dir === ldir ? clip.names : undefined}
                onContext={(x, y, entry) => setMenu({ x, y, side: 'local', entry })}
              />
              <FilePane
                side="remote"
                title={
                  <span className="fm2-who">
                    <Server /> Server
                  </span>
                }
                active={!isLocal}
                path={dir}
                pathInput={pathInput}
                canUp={dir !== '/'}
                entries={entries}
                sel={sel}
                busy={busy}
                onFocus={() => setActive('remote')}
                onSel={setSel}
                onOpen={openRemote}
                onUp={() => void load(sid, parentPath(dir))}
                onHome={() => void (session && load(sid, session.home))}
                onReload={() => void reload()}
                onPathInput={setPathInput}
                onPathSubmit={(v) => void load(sid, v)}
                onKey={onKey('remote')}
                onDropFrom={(_from, names, into) => void uploadNames(names, into)}
                onMoveInto={(names, into) => void moveRemote(names, into)}
                cut={clip?.cut && clip.side === 'remote' && clip.dir === dir ? clip.names : undefined}
                onDropFiles={(paths, into) => void uploadPaths(paths, into)}
                onContext={(x, y, entry) => setMenu({ x, y, side: 'remote', entry })}
              />
            </div>
            <TransferQueue sid={sid} onSaved={() => void reloadRef.current()} />
            {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu)} onClose={closeMenu} />}
          </>
        )}
      </div>
    </div>
  )
}
