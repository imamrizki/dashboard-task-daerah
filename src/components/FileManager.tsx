import {
  ArrowUp,
  Download,
  File,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  Link2,
  RefreshCw,
  Shield,
  SquarePen,
  TextCursorInput,
  Trash2,
  Upload,
  UserCog
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent, type MouseEvent } from 'react'
import type { ErrorCode, SftpEntry, SftpSession } from '../../shared/types'
import { baseName, breadcrumbs, fmtDate, fmtSize, joinPath, parentPath } from '../lib/paths'
import { useStore, type FmTarget } from '../store'
import { TransferQueue } from './TransferQueue'

type Phase = 'connecting' | 'creds' | 'ready' | 'failed'
interface Err {
  code: ErrorCode
  message: string
}

const EVENTS_POLL_MS = 2000

// Folder terakhir yang dibuka per login (user@host:port), disimpan di komputer ini.
const lastDirKey = (label: string) => `fm.lastDir.${label}`
const readLastDir = (label: string): string | null => {
  try {
    return localStorage.getItem(lastDirKey(label))
  } catch {
    return null
  }
}
const writeLastDir = (label: string, dir: string) => {
  try {
    localStorage.setItem(lastDirKey(label), dir)
  } catch {
    /* penyimpanan tidak tersedia: abaikan */
  }
}

export function FileManager({ target, hidden = false }: { target: FmTarget; hidden?: boolean }) {
  const closeFm = useStore((s) => s.closeFm)
  const showToast = useStore((s) => s.showToast)
  const askText = useStore((s) => s.askText)

  const [phase, setPhase] = useState<Phase>(target.forceCreds ? 'creds' : 'connecting')
  const [error, setError] = useState<Err | null>(null)
  const [session, setSession] = useState<SftpSession | null>(null)
  const sidRef = useRef<string | null>(null)
  const labelRef = useRef('')
  const closedRef = useRef(false)
  const [dir, setDir] = useState('/')
  const [entries, setEntries] = useState<SftpEntry[]>([])
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState<string | null>(null)
  const [pathInput, setPathInput] = useState('/')
  const [dragging, setDragging] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [creds, setCreds] = useState({ username: '', password: '', privateKeyPath: '', passphrase: '', save: true })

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
      const last = readLastDir(r.data.label)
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

  // ---- daftar berkas ----
  const load = useCallback(
    // quiet: galat selain sesi habis tidak ditampilkan (dipakai saat mencoba membuka folder terakhir).
    async (sid: string, path: string, quiet = false): Promise<boolean> => {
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
      if (labelRef.current) writeLastDir(labelRef.current, r.data.path)
      setDir(r.data.path)
      setPathInput(r.data.path)
      setEntries(r.data.entries)
      setSel(new Set())
      return true
    },
    [showToast]
  )

  const sid = session?.sid ?? ''
  const reload = () => load(sid, dir)
  // Untuk antrean transfer: muat ulang folder yang sedang dibuka setelah hasil edit tersimpan ke server.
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
  const selected = useMemo(() => [...sel].map((n) => byName.get(n)).filter((e): e is SftpEntry => !!e), [sel, byName])
  const one = selected.length === 1 ? selected[0] : null

  const clickRow = (e: MouseEvent, name: string) =>
    setSel((s) => {
      const n = new Set(e.ctrlKey || e.metaKey ? s : [])
      if (e.ctrlKey || e.metaKey) {
        if (n.has(name)) n.delete(name)
        else n.add(name)
      } else n.add(name)
      return n
    })

  const open = (en: SftpEntry) => {
    if (en.dir) void load(sid, joinPath(dir, en.name))
    else void edit(en)
  }

  // ---- aksi ----
  const run = async (label: string, fn: () => Promise<{ ok: true } | { ok: false; message: string }>, okMsg?: string) => {
    setBusy(label)
    const r = await fn()
    setBusy(null)
    if (!r.ok) {
      showToast(r.message)
      return false
    }
    if (okMsg) showToast(okMsg)
    return true
  }

  const newFolder = async () => {
    const name = (await askText('Nama folder baru', '', 'Buat'))?.trim()
    if (name && (await run('Membuat folder…', () => window.api.sftp.mkdir(sid, joinPath(dir, name))))) await reload()
  }

  const newFile = async () => {
    const name = (await askText('Nama berkas baru', '', 'Buat'))?.trim()
    if (name && (await run('Membuat berkas…', () => window.api.sftp.touch(sid, joinPath(dir, name))))) await reload()
  }

  const rename = async () => {
    if (!one) return
    const name = (await askText(`Ganti nama "${one.name}"`, one.name, 'Ganti'))?.trim()
    if (!name || name === one.name) return
    if (byName.has(name) && !window.confirm(`"${name}" sudah ada. Rename gagal bila tujuan sudah ada. Lanjutkan mencoba?`)) return
    if (await run('Mengganti nama…', () => window.api.sftp.rename(sid, joinPath(dir, one.name), joinPath(dir, name)))) await reload()
  }

  const chmod = async () => {
    if (selected.length === 0) return
    const mode = (await askText(`Mode (oktal) untuk ${selected.length === 1 ? `"${selected[0].name}"` : `${selected.length} item`}`, selected[0].mode.slice(-3), 'Terapkan'))?.trim()
    if (!mode) return
    let ok = true
    for (const en of selected) ok = (await run('Mengubah izin…', () => window.api.sftp.chmod(sid, joinPath(dir, en.name), mode))) && ok
    if (ok) showToast('Izin diubah')
    await reload()
  }

  // Format "owner:grup"; salah satu boleh dikosongkan (mis. ":www-data" hanya mengubah grup). Nama dikenali dari daftar; selain itu pakai angka (uid/gid).
  const chown = async () => {
    if (selected.length === 0) return
    const first = selected[0]
    const text = (
      await askText(`Owner:grup untuk ${selected.length === 1 ? `"${first.name}"` : `${selected.length} item`} (mis. www-data:www-data)`, `${first.owner}:${first.group}`, 'Terapkan')
    )?.trim()
    if (!text) return
    const [o = '', g = '', ...rest] = text.split(':')
    if (rest.length > 0) return void showToast('Format: owner:grup')
    let ok = true
    for (const en of selected) {
      // Bagian yang sama dengan nilai sekarang tidak dikirim, agar tidak memicu penolakan yang tidak perlu.
      const owner = o.trim() === en.owner ? '' : o.trim()
      const group = g.trim() === en.group ? '' : g.trim()
      if (owner === '' && group === '') continue
      ok = (await run('Mengubah owner…', () => window.api.sftp.chown(sid, joinPath(dir, en.name), owner, group))) && ok
    }
    if (ok) showToast('Owner diubah')
    await reload()
  }

  const remove = async () => {
    if (selected.length === 0) return
    const names = selected.map((e) => e.name)
    const label = names.length === 1 ? `"${names[0]}"` : `${names.length} item`
    const hasDir = selected.some((e) => e.dir)
    if (!window.confirm(`Hapus ${label}${hasDir ? ' beserta seluruh isinya' : ''} dari server?\n\nTindakan ini tidak bisa dibatalkan.`)) return
    if (await run('Menghapus…', () => window.api.sftp.remove(sid, names.map((n) => joinPath(dir, n))), 'Dihapus')) await reload()
    else await reload()
  }

  const download = async () => {
    if (!one || one.dir) return
    setBusy('Mengunduh…')
    const r = await window.api.sftp.download(sid, joinPath(dir, one.name))
    setBusy(null)
    if (!r.ok) showToast(r.message)
    else if (r.data.saved) showToast(`Tersimpan: ${r.data.path}`)
  }

  const edit = async (en: SftpEntry | null = one) => {
    if (!en || en.dir) return
    setBusy('Membuka di VS Code…')
    const r = await window.api.sftp.edit(sid, joinPath(dir, en.name))
    setBusy(null)
    showToast(r.ok ? 'Dibuka di VS Code. Setiap simpan diunggah otomatis.' : r.message)
  }

  const upload = async (paths?: string[]) => {
    if (paths) {
      const clash = paths.map(baseName).filter((n) => byName.has(n))
      if (clash.length && !window.confirm(`Berkas berikut sudah ada dan akan ditimpa:\n\n${clash.slice(0, 10).join('\n')}${clash.length > 10 ? '\n…' : ''}\n\nLanjutkan?`)) return
    }
    setBusy('Mengunggah…')
    setNotice(null)
    const r = await window.api.sftp.upload(sid, dir, paths)
    setBusy(null)
    if (!r.ok) return showToast(r.message)
    const { done, failed } = r.data
    if (done.length) showToast(`${done.length} berkas diunggah`)
    if (failed.length) setNotice(`Gagal: ${failed.map((f) => `${f.name} (${f.error})`).join('; ')}`)
    if (done.length || failed.length) await reload()
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    if (phase !== 'ready' || busy) return
    const paths = [...e.dataTransfer.files].map((f) => window.api.files.pathFor(f)).filter(Boolean)
    if (paths.length) void upload(paths)
  }

  const goPath = (e: FormEvent) => {
    e.preventDefault()
    if (pathInput.trim()) void load(sid, pathInput.trim())
  }

  const forgetAndRetry = async () => {
    if (!window.confirm(`Lupakan host key ${target.hostId} dan sambung ulang?\n\nLakukan hanya jika server memang diganti/diinstal ulang.`)) return
    await window.api.vault.forgetHostKey(target.hostId)
    void connect(false)
  }

  // ---- tampilan ----
  return (
    <div className={`overlay task-overlay ${hidden ? 'parked' : ''}`} role="dialog" aria-modal="true" aria-label="File manager" aria-hidden={hidden || undefined}>
      <div
        className={`modal fm ${dragging ? 'dragging' : ''}`}
        onDragOver={(e) => {
          if (phase === 'ready') {
            e.preventDefault()
            setDragging(true)
          }
        }}
        onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
        onDrop={onDrop}
      >
        <div className="actions">
          <h2 className="with-icon">
            <FolderOpen /> {target.label}
          </h2>
          {session && <span className="muted small">login sebagai {session.label.split('@')[0]}</span>}
          <span className="spacer" />
          <button onClick={closeFm}>Tutup</button>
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
            <form className="actions pathbar" onSubmit={goPath}>
              <button type="button" onClick={() => void load(sid, parentPath(dir))} disabled={dir === '/'} title="Naik satu folder" aria-label="Naik satu folder">
                <ArrowUp />
              </button>
              <button type="button" onClick={() => void reload()} title="Muat ulang" aria-label="Muat ulang">
                <RefreshCw />
              </button>
              <input className="search" value={pathInput} onChange={(e) => setPathInput(e.target.value)} aria-label="Path" spellCheck={false} />
              <button type="submit">Buka</button>
            </form>
            <div className="fm-locbar">
              <nav className="crumbs" aria-label="Lokasi">
                {breadcrumbs(dir).map((c, i) => (
                  <button key={c.path} className="link-btn" onClick={() => void load(sid, c.path)}>
                    {i === 0 ? '/' : c.label}
                  </button>
                ))}
              </nav>
              <span className="muted small fm-count" role="status">
                {busy ?? `${entries.length} item${selected.length ? `, ${selected.length} dipilih` : ''}`}
              </span>
            </div>

            <div className="actions fm-tools">
              <button onClick={() => void newFolder()}>
                <FolderPlus /> Folder
              </button>
              <button onClick={() => void newFile()}>
                <FilePlus /> Berkas
              </button>
              <button onClick={() => void upload()}>
                <Upload /> Unggah
              </button>
              <button onClick={() => void download()} disabled={!one || one.dir}>
                <Download /> Unduh
              </button>
              <button onClick={() => void edit()} disabled={!one || one.dir} title="Buka di VS Code; setiap simpan diunggah otomatis">
                <SquarePen /> Edit
              </button>
              <button onClick={() => void rename()} disabled={!one}>
                <TextCursorInput /> Ganti nama
              </button>
              <button onClick={() => void chmod()} disabled={selected.length === 0}>
                <Shield /> chmod
              </button>
              <button onClick={() => void chown()} disabled={selected.length === 0} title="Ubah owner dan grup (biasanya butuh hak root)">
                <UserCog /> Owner
              </button>
              <button onClick={() => void remove()} disabled={selected.length === 0}>
                <Trash2 /> Hapus
              </button>
            </div>

            {notice && (
              <div className="notice err" role="alert">
                {notice}
              </div>
            )}

            <div className="table-wrap fm-table">
              <table>
                <thead>
                  <tr>
                    <th>Nama</th>
                    <th>Ukuran</th>
                    <th>Diubah</th>
                    <th>Izin</th>
                    <th>Owner</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((en) => (
                    <tr key={en.name} className={sel.has(en.name) ? 'selected' : ''} onClick={(e) => clickRow(e, en.name)} onDoubleClick={() => open(en)}>
                      <td>
                        <span className="with-icon">
                          {en.dir ? <Folder className="ico-dir" /> : en.link ? <Link2 /> : <File />} {en.name}
                        </span>
                      </td>
                      <td className="muted">{en.dir ? '' : fmtSize(en.size)}</td>
                      <td className="muted">{fmtDate(en.mtime)}</td>
                      <td className="mono muted">{en.mode}</td>
                      <td className="muted" title={`uid ${en.uid} · gid ${en.gid}`}>
                        {en.owner}:{en.group}
                      </td>
                    </tr>
                  ))}
                  {entries.length === 0 && (
                    <tr>
                      <td colSpan={5} className="muted center-cell">
                        Folder kosong. Seret berkas ke sini untuk mengunggah.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <TransferQueue sid={sid} onSaved={() => void reloadRef.current()} />
            {dragging && <div className="drop-hint">Lepas untuk mengunggah ke {dir}</div>}
          </>
        )}
      </div>
    </div>
  )
}
