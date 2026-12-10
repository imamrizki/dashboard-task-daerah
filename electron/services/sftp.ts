import { createHash, randomBytes } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, lstatSync, mkdirSync, readdirSync, rmSync, statSync, unwatchFile, watchFile } from 'node:fs'
import { basename, dirname, isAbsolute, join, posix } from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { Client, SFTPWrapper } from 'ssh2'
import type { Readable } from 'node:stream'
import type { SftpEntry, SftpEvent, SftpListing, SftpSession, SftpTransfer, SftpTransferOp, TransferSummary } from '../../shared/types'
import { copyName, shellQuote } from '../../shared/copyName'
import { AppError } from './errors'
import { BAD_WIN_NAME } from './localFs'
import { connectSsh, type ConnectOpts, type KnownHostsStore } from './ssh'

const MAX_EDIT_BYTES = 100 * 1024 * 1024
const MAX_SESSIONS = 10
// Antrean transfer per sesi: bila melebihi batas ini, baris selesai yang paling lama dibuang.
const MAX_TRANSFERS = 100
// Berkas yang diawasi untuk diunggah balik (lintas sesi); yang paling lama dilepas bila melebihi batas.
const MAX_EDITS = 50
const MAX_EVENTS = 100
// Batas panjang path lokal (Windows MAX_PATH 260) sebelum memakai folder pendek ber-hash.
const MAX_LOCAL_PATH = 240
// Batas jumlah berkas satu kali transfer folder (unggah/unduh).
const MAX_TREE_FILES = 5000
const UNSAFE_LOCAL = /["&|<>^%]/

export interface SftpDeps {
  known: KnownHostsStore
  // Folder temp tempat file hasil "edit di VS Code" diunduh.
  editDir: string
  // Membuka file lokal di editor eksternal; melempar AppError('NO_VSCODE') bila tidak tersedia.
  launchEditor: (localPath: string) => void | Promise<void>
  idleMs?: number
  pollMs?: number
  // Dipanggil bila unggah balik gagal saat file manager sudah ditutup (tidak ada yang menampilkan galatnya).
  onBackgroundError?: (remote: string, message: string) => void
}

// Berkas yang sedang diedit: tetap diawasi walau file manager ditutup; saat disimpan diunggah lewat sesi
// dengan login yang sama, atau sesi latar yang disambungkan ulang otomatis.
interface EditState {
  key: string
  remote: string
  busy: boolean
  again: boolean
}

interface Session {
  conn: Client
  sftp: SFTPWrapper
  label: string
  last: number
  // Sesi latar untuk unggah balik setelah file manager ditutup (tidak dipegang UI).
  background: boolean
  events: SftpEvent[]
  transfers: SftpTransfer[]
  // Nama -> id yang pernah terlihat di listing (SFTP hanya menerima id numerik saat chown).
  users: Map<string, number>
  groups: Map<string, number>
}

type Cb<T> = (err: Error | null | undefined, res?: T) => void
const call = <T = void>(fn: (cb: Cb<T>) => void): Promise<T> =>
  new Promise<T>((resolve, reject) => fn((err, res) => (err ? reject(err) : resolve(res as T))))

// Galat dari server SFTP dibungkus agar UI menerima pesan yang rapi.
async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof AppError) throw e
    throw new AppError('SFTP', (e as Error).message || 'Operasi SFTP gagal.')
  }
}

// "-rw-r--r--  1 tim  staff  4096 Jan  1 00:00 nama" -> pemilik dan grup; null bila formatnya tidak dikenali.
export function parseLongname(l: unknown): { owner: string; group: string } | null {
  const m = typeof l === 'string' ? l.match(/^\S{10}[+@.]?\s+\d+\s+(\S+)\s+(\S+)\s/) : null
  return m ? { owner: m[1]!, group: m[2]! } : null
}

// Satu segmen path lokal yang aman untuk Windows dan baris perintah editor.
const seg = (x: string): string => x.replace(/:/g, '_').replace(/[^\w.\- ()@]/g, '_').replace(/[. ]+$/, '_') || '_'

const cleanPath = (p: unknown): string => {
  if (typeof p !== 'string' || p === '' || p.includes('\0')) throw new AppError('INVALID', 'Path tidak valid.')
  return p
}

export class SftpManager {
  private readonly sessions = new Map<string, Session>()
  // Path lokal -> berkas yang diedit, bertahan setelah sesinya ditutup.
  private readonly edits = new Map<string, EditState>()
  // Login per label sesi, untuk menyambung ulang saat menyimpan; dibuang bila tak ada lagi berkas yang diedit.
  private readonly logins = new Map<string, { opts: ConnectOpts; title: string }>()
  private readonly reconnecting = new Map<string, Promise<Session>>()
  private nextTransfer = 1
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(private readonly deps: SftpDeps) {}

  // ---------- siklus hidup ----------

  startIdleTimer(): void {
    if (this.timer) return
    const idle = this.deps.idleMs ?? 20 * 60 * 1000
    this.timer = setInterval(() => {
      const now = Date.now()
      for (const [sid, s] of this.sessions) if (now - s.last > idle) this.disconnect(sid)
    }, Math.min(60_000, idle)).unref()
  }

  // title: nama tampilan (mis. "KAB. X (host:port)"), dipakai sebagai nama folder temp edit.
  async connect(opts: ConnectOpts, label: string, title = label): Promise<SftpSession> {
    const { sid, session } = await this.open(opts, label, false)
    this.logins.set(label, { opts, title })
    let home = '/'
    try {
      home = await call<string>((cb) => session.sftp.realpath('.', cb))
    } catch {
      /* pakai / */
    }
    return { sid, label, home }
  }

  private async open(opts: ConnectOpts, label: string, background: boolean): Promise<{ sid: string; session: Session }> {
    if (this.sessions.size >= MAX_SESSIONS) {
      // Sesi latar boleh dikorbankan; tersambung ulang sendiri bila diperlukan.
      const bg = [...this.sessions].find(([, s]) => s.background)
      if (bg) this.disconnect(bg[0])
      else throw new AppError('INVALID', 'Terlalu banyak sesi SFTP terbuka. Tutup salah satu dulu.')
    }
    const conn = await connectSsh(opts, this.deps.known)
    let sftp: SFTPWrapper
    try {
      sftp = await call<SFTPWrapper>((cb) => conn.sftp(cb))
    } catch (e) {
      conn.end()
      throw new AppError('SFTP', `Subsystem SFTP tidak tersedia: ${(e as Error).message}`)
    }
    const sid = randomBytes(16).toString('hex')
    const session: Session = { conn, sftp, label, last: Date.now(), background, users: new Map(), groups: new Map(), events: [], transfers: [] }
    conn.on('close', () => this.sessions.delete(sid))
    this.sessions.set(sid, session)
    return { sid, session }
  }

  // Sesi untuk unggah balik: sesi terbuka dengan login yang sama, atau sambungkan ulang di latar.
  private sessionFor(key: string): Promise<Session> {
    const open = [...this.sessions.values()].filter((s) => s.label === key)
    const live = open.find((s) => !s.background) ?? open[0]
    if (live) {
      live.last = Date.now()
      return Promise.resolve(live)
    }
    const pending = this.reconnecting.get(key)
    if (pending) return pending
    const login = this.logins.get(key)
    if (!login) return Promise.reject(new AppError('NO_SESSION', 'Login untuk menyimpan berkas ini sudah tidak ada. Buka ulang file manager.'))
    const p = this.open(login.opts, key, true)
      .then((r) => r.session)
      .finally(() => this.reconnecting.delete(key))
    this.reconnecting.set(key, p)
    return p
  }

  disconnect(sid: string): void {
    const s = this.sessions.get(sid)
    if (!s) return
    this.sessions.delete(sid)
    // Berkas yang sedang diedit tetap diawasi; login dibuang hanya bila tak ada lagi yang memakainya.
    if (![...this.edits.values()].some((e) => e.key === s.label) && ![...this.sessions.values()].some((x) => x.label === s.label)) this.logins.delete(s.label)
    try {
      s.conn.end()
    } catch {
      /* abaikan */
    }
  }

  closeAll(): void {
    for (const sid of [...this.sessions.keys()]) this.disconnect(sid)
    for (const local of this.edits.keys()) unwatchFile(local)
    this.edits.clear()
    this.logins.clear()
    try {
      // Di Windows berkas yang masih dibuka VS Code/antivirus bisa membuat folder gagal dihapus (ENOTEMPTY/EBUSY/EPERM).
      // Sisa folder temp tidak berbahaya; jangan sampai menggagalkan proses keluar aplikasi.
      rmSync(this.deps.editDir, { recursive: true, force: true, maxRetries: 2, retryDelay: 50 })
    } catch {
      /* biarkan; dicoba lagi saat keluar berikutnya */
    }
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  // Jumlah sesi yang dibuka file manager (tanpa sesi latar unggah balik).
  count(): number {
    return [...this.sessions.values()].filter((s) => !s.background).length
  }

  // Path lokal mengikuti nama server dan path di server: <temp>/<nama server>/var/www/.../berkas.
  private localFor(label: string, remote: string): string {
    const title = this.logins.get(label)?.title ?? label
    const parts = remote.split('/').filter((x) => x && x !== '.' && x !== '..').map(seg)
    const full = join(this.deps.editDir, seg(title), ...parts)
    if (full.length <= MAX_LOCAL_PATH) return full
    const hash = createHash('sha1').update(remote).digest('hex').slice(0, 10)
    return join(this.deps.editDir, seg(title).slice(0, 60), '_', hash, parts[parts.length - 1]!.slice(-80))
  }

  private get(sid: string): Session {
    const s = typeof sid === 'string' ? this.sessions.get(sid) : undefined
    if (!s) throw new AppError('NO_SESSION', 'Sesi SFTP tidak ditemukan / sudah berakhir. Buka ulang file manager.')
    s.last = Date.now()
    return s
  }

  // ---------- operasi berkas ----------

  list(sid: string, path: string): Promise<SftpListing> {
    return guard(async () => {
      const { sftp } = this.get(sid)
      const dir = await call<string>((cb) => sftp.realpath(path || '.', cb))
      const session = this.get(sid)
      const raw = await call<{ filename: string; longname?: string; attrs: { isDirectory(): boolean; isSymbolicLink(): boolean; size: number; mtime: number; mode: number; uid: number; gid: number } }[]>((cb) => sftp.readdir(dir, cb))
      const entries: SftpEntry[] = []
      for (const e of raw) {
        if (e.filename === '.' || e.filename === '..') continue
        let dirFlag = e.attrs.isDirectory()
        const link = e.attrs.isSymbolicLink()
        if (link) {
          try {
            dirFlag = (await call<{ isDirectory(): boolean }>((cb) => sftp.stat(posix.join(dir, e.filename), cb))).isDirectory()
          } catch {
            /* tautan rusak: anggap berkas */
          }
        }
        const names = parseLongname(e.longname)
        const uid = e.attrs.uid ?? 0
        const gid = e.attrs.gid ?? 0
        if (names) {
          if (!/^\d+$/.test(names.owner)) session.users.set(names.owner, uid)
          if (!/^\d+$/.test(names.group)) session.groups.set(names.group, gid)
        }
        entries.push({
          name: e.filename,
          uid,
          gid,
          owner: names?.owner ?? String(uid),
          group: names?.group ?? String(gid),
          dir: dirFlag,
          link,
          size: e.attrs.size,
          mtime: e.attrs.mtime * 1000,
          mode: (e.attrs.mode & 0o7777).toString(8).padStart(4, '0')
        })
      }
      entries.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) : a.dir ? -1 : 1))
      return { path: dir, entries }
    })
  }

  mkdir(sid: string, path: string): Promise<void> {
    return guard(() => call((cb) => this.get(sid).sftp.mkdir(cleanPath(path), cb)))
  }

  // Berkas kosong baru (gagal bila sudah ada, agar tidak menimpa tanpa sengaja).
  touch(sid: string, path: string): Promise<void> {
    return guard(async () => {
      const { sftp } = this.get(sid)
      const p = cleanPath(path)
      const exists = await call<unknown>((cb) => sftp.stat(p, cb)).then(
        () => true,
        () => false
      )
      if (exists) throw new AppError('SFTP', 'Berkas sudah ada.')
      await new Promise<void>((resolve, reject) => {
        const ws = sftp.createWriteStream(p, { flags: 'wx' })
        ws.on('error', reject)
        ws.on('close', resolve)
        ws.end()
      })
    })
  }

  rename(sid: string, from: string, to: string): Promise<void> {
    return guard(() => call((cb) => this.get(sid).sftp.rename(cleanPath(from), cleanPath(to), cb)))
  }

  chmod(sid: string, path: string, mode: string): Promise<void> {
    return guard(async () => {
      if (!/^[0-7]{3,4}$/.test(mode ?? '')) throw new AppError('INVALID', 'Mode harus oktal, mis. 644.')
      await call((cb) => this.get(sid).sftp.chmod(cleanPath(path), parseInt(mode, 8), cb))
    })
  }

  // Ubah pemilik dan/atau grup. Nama dikenali dari listing yang pernah dibuka; selain itu pakai angka (uid/gid).
  // Server biasanya hanya mengizinkan root mengubah pemilik, jadi penolakannya diteruskan apa adanya.
  chown(sid: string, path: string, owner: string, group: string): Promise<void> {
    return guard(async () => {
      const session = this.get(sid)
      const resolve = (v: unknown, known: Map<string, number>, what: string): number | null => {
        if (v === undefined || v === null || v === '') return null
        if (typeof v !== 'string') throw new AppError('INVALID', `${what} tidak valid.`)
        if (/^\d{1,10}$/.test(v)) return Number(v)
        const id = known.get(v)
        if (id === undefined) throw new AppError('INVALID', `${what} "${v}" belum dikenal. Pakai angka (uid/gid) atau nama yang tampil di daftar.`)
        return id
      }
      const uid = resolve(owner, session.users, 'Pemilik')
      const gid = resolve(group, session.groups, 'Grup')
      if (uid === null && gid === null) throw new AppError('INVALID', 'Isi pemilik dan/atau grup.')
      const p = cleanPath(path)
      // SFTP chown selalu membawa pasangan uid+gid, jadi nilai yang tidak diubah diambil dari kondisi sekarang.
      const cur = await call<{ uid: number; gid: number }>((cb) => session.sftp.stat(p, cb))
      await call((cb) => session.sftp.chown(p, uid ?? cur.uid, gid ?? cur.gid, cb))
    })
  }

  // Salin di server (Ctrl+C lalu Ctrl+V di panel server). SFTP tidak punya perintah salin, jadi memakai `cp -a`
  // lewat koneksi SSH yang sama. Di folder yang sama dibuat "nama (salinan)"; di folder lain nama yang ada tidak ditimpa.
  copyTo(sid: string, paths: string[], destDir: string): Promise<{ copied: string[] }> {
    return guard(async () => {
      const s = this.get(sid)
      if (!Array.isArray(paths) || paths.length === 0 || paths.length > 500) throw new AppError('INVALID', 'Daftar berkas tidak valid.')
      const dest = posix.normalize(cleanPath(destDir))
      if (!dest.startsWith('/')) throw new AppError('INVALID', 'Folder tujuan harus path absolut.')
      const taken = new Set((await call<{ filename: string }[]>((cb) => s.sftp.readdir(dest, cb))).map((e) => e.filename))
      const copied: string[] = []
      for (const raw of paths) {
        const src = posix.normalize(cleanPath(raw))
        if (!src.startsWith('/') || src === '/') throw new AppError('INVALID', 'Path sumber tidak valid.')
        if (dest === src || dest.startsWith(src + '/')) throw new AppError('INVALID', `"${posix.basename(src)}" tidak bisa disalin ke dalam dirinya sendiri.`)
        let name = posix.basename(src)
        if (taken.has(name)) {
          if (posix.dirname(src) !== dest) throw new AppError('SFTP', `"${name}" sudah ada di ${dest}.`)
          const st = await call<{ isDirectory(): boolean }>((cb) => s.sftp.lstat(src, cb))
          name = copyName(name, (n) => taken.has(n), st.isDirectory())
        }
        await this.exec(s.conn, `cp -a -- ${shellQuote(src)} ${shellQuote(posix.join(dest, name))}`)
        taken.add(name)
        copied.push(name)
      }
      return { copied }
    })
  }

  // Menjalankan satu perintah lewat SSH; galat membawa stderr dari server.
  private exec(conn: Client, cmd: string, timeoutMs = 10 * 60_000): Promise<void> {
    return new Promise((resolve, reject) => {
      conn.exec(cmd, (err, stream) => {
        if (err) return reject(new AppError('SFTP', 'Server tidak mengizinkan menjalankan perintah, jadi salin di server tidak tersedia.'))
        let stderr = ''
        const timer = setTimeout(() => {
          stream.close()
          reject(new AppError('SFTP', 'Salin di server terlalu lama dan dihentikan.'))
        }, timeoutMs)
        stream.on('data', () => {})
        stream.stderr.on('data', (d: Buffer) => {
          if (stderr.length < 2000) stderr += d.toString()
        })
        stream.on('close', (code: number | null) => {
          clearTimeout(timer)
          if (code === 0) resolve()
          else reject(new AppError('SFTP', stderr.trim() || `Perintah gagal (kode ${code ?? '?'}).`))
        })
      })
    })
  }

  remove(sid: string, paths: string[]): Promise<void> {
    return guard(async () => {
      const { sftp } = this.get(sid)
      if (!Array.isArray(paths) || paths.length === 0) throw new AppError('INVALID', 'Tidak ada yang dihapus.')
      for (const raw of paths) {
        const target = cleanPath(raw)
        // Hanya path absolut (relatif seperti "." berarti folder home), dan tidak pernah root.
        if (!target.startsWith('/')) throw new AppError('INVALID', 'Hapus hanya menerima path absolut.')
        if (posix.normalize(target) === '/') throw new AppError('INVALID', 'Path root tidak boleh dihapus.')
        await this.rmrf(sftp, target)
      }
    })
  }

  // lstat (bukan stat): tautan simbolik dihapus sebagai tautan, tidak diikuti ke isinya.
  private async rmrf(sftp: SFTPWrapper, target: string): Promise<void> {
    const st = await call<{ isDirectory(): boolean }>((cb) => sftp.lstat(target, cb))
    if (st.isDirectory()) {
      const list = await call<{ filename: string }[]>((cb) => sftp.readdir(target, cb))
      for (const e of list) {
        if (e.filename === '.' || e.filename === '..') continue
        await this.rmrf(sftp, posix.join(target, e.filename))
      }
      await call((cb) => sftp.rmdir(target, cb))
    } else {
      await call((cb) => sftp.unlink(target, cb))
    }
  }

  // ---------- transfer ----------

  download(sid: string, remote: string, localPath: string): Promise<void> {
    return guard(async () => {
      const session = this.get(sid)
      const { sftp } = session
      const st = await call<{ isDirectory(): boolean; size: number }>((cb) => sftp.stat(cleanPath(remote), cb))
      if (st.isDirectory()) throw new AppError('INVALID', 'Tidak bisa mengunduh folder.')
      const t = this.track(session, 'download', posix.basename(remote), remote, localPath, st.size)
      try {
        await this.copy(t, sftp.createReadStream(remote), createWriteStream(localPath))
      } catch (e) {
        rmSync(localPath, { force: true }) // jangan tinggalkan berkas setengah jadi
        throw e
      }
    })
  }

  // Berkas dan folder (rekursif). Hasil per berkas: satu gagal tidak menghentikan yang lain.
  upload(sid: string, remoteDir: string, localPaths: string[]): Promise<TransferSummary> {
    return guard(async () => {
      const session = this.get(sid)
      const { sftp } = session
      const dir = cleanPath(remoteDir)
      const summary: TransferSummary = { done: [], failed: [] }
      // Rencana: folder yang perlu dibuat di server dan berkas yang diunggah. Tautan simbolik ke folder tidak diikuti.
      const dirs: string[] = []
      // error: gagal sejak perencanaan (mis. berkas lokal tidak ada); tetap masuk antrean agar terlihat.
      const files: { local: string; remote: string; name: string; size: number; error?: string }[] = []
      const walk = (local: string, remote: string, top: boolean) => {
        const ls = lstatSync(local)
        if (ls.isSymbolicLink() && !top) {
          const st = statSync(local)
          if (st.isDirectory()) return summary.failed.push({ name: local, error: 'Tautan simbolik ke folder dilewati.' })
        }
        const st = statSync(local)
        if (st.isDirectory()) {
          dirs.push(remote)
          for (const n of readdirSync(local)) walk(join(local, n), posix.join(remote, n), false)
        } else {
          if (files.length >= MAX_TREE_FILES) throw new AppError('TOO_LARGE', `Lebih dari ${MAX_TREE_FILES} berkas dalam satu kali unggah. Pilih folder yang lebih kecil.`)
          files.push({ local, remote, name: basename(local), size: st.size })
        }
      }
      for (const raw of Array.isArray(localPaths) ? localPaths : []) {
        const local = String(raw)
        try {
          walk(local, posix.join(dir, basename(local)), true)
        } catch (e) {
          if (e instanceof AppError) throw e
          files.push({ local, remote: posix.join(dir, basename(local)), name: basename(local), size: 0, error: (e as Error).message })
        }
      }
      for (const d of dirs) {
        try {
          await call((cb) => sftp.mkdir(d, cb))
        } catch {
          const st = await call<{ isDirectory(): boolean }>((cb) => sftp.stat(d, cb)).catch(() => null)
          if (!st?.isDirectory()) summary.failed.push({ name: d, error: 'Folder tidak bisa dibuat di server.' })
        }
      }
      // Semua berkas masuk antrean dulu (menunggu = berjalan dengan 0 byte), lalu diunggah satu per satu.
      const queued = files.map((f) => ({ ...f, t: this.track(session, 'upload', f.name, f.local, f.remote, f.size) }))
      for (const { local, remote, name, t, error } of queued) {
        try {
          if (error !== undefined) throw new Error(error)
          t.startedAt = Date.now()
          await this.copy(t, createReadStream(local), sftp.createWriteStream(remote))
          summary.done.push(name)
        } catch (e) {
          this.end(t, (e as Error).message)
          summary.failed.push({ name, error: (e as Error).message })
        }
      }
      return summary
    })
  }

  // Unduh berkas/folder (rekursif) dari server ke folder lokal. Tautan simbolik ke folder tidak diikuti.
  downloadTo(sid: string, remotePaths: string[], localDir: string): Promise<TransferSummary> {
    return guard(async () => {
      const session = this.get(sid)
      const { sftp } = session
      if (typeof localDir !== 'string' || !isAbsolute(localDir) || localDir.includes('\0')) throw new AppError('INVALID', 'Folder lokal tidak valid.')
      if (!existsSync(localDir) || !statSync(localDir).isDirectory()) throw new AppError('LOCAL', `Folder lokal tidak ditemukan: ${localDir}`)
      if (!Array.isArray(remotePaths) || remotePaths.length === 0 || remotePaths.length > 500) throw new AppError('INVALID', 'Tidak ada yang diunduh.')
      const summary: TransferSummary = { done: [], failed: [] }
      const dirs: string[] = []
      const files: { remote: string; local: string; name: string; size: number }[] = []
      type Attrs = { isDirectory(): boolean; isSymbolicLink(): boolean; size: number }
      const walk = async (remote: string, local: string, attrs: Attrs, top: boolean): Promise<void> => {
        const name = posix.basename(remote)
        if (BAD_WIN_NAME.test(name)) {
          summary.failed.push({ name: remote, error: 'Nama berisi karakter yang tidak didukung Windows.' })
          return
        }
        let a = attrs
        if (a.isSymbolicLink()) {
          a = await call<Attrs>((cb) => sftp.stat(remote, cb))
          if (a.isDirectory() && !top) {
            summary.failed.push({ name: remote, error: 'Tautan simbolik ke folder dilewati.' })
            return
          }
        }
        if (a.isDirectory()) {
          dirs.push(local)
          const list = await call<{ filename: string; attrs: Attrs }[]>((cb) => sftp.readdir(remote, cb))
          for (const e of list) {
            if (e.filename === '.' || e.filename === '..') continue
            await walk(posix.join(remote, e.filename), join(local, e.filename), e.attrs, false)
          }
        } else {
          if (files.length >= MAX_TREE_FILES) throw new AppError('TOO_LARGE', `Lebih dari ${MAX_TREE_FILES} berkas dalam satu kali unduh. Pilih folder yang lebih kecil.`)
          files.push({ remote, local, name, size: a.size })
        }
      }
      for (const raw of remotePaths) {
        const remote = cleanPath(raw)
        try {
          const st = await call<Attrs>((cb) => sftp.lstat(remote, cb))
          await walk(remote, join(localDir, posix.basename(remote)), st, true)
        } catch (e) {
          if (e instanceof AppError && e.code === 'TOO_LARGE') throw e
          summary.failed.push({ name: posix.basename(remote), error: (e as Error).message })
        }
      }
      for (const d of dirs) mkdirSync(d, { recursive: true })
      const queued = files.map((f) => ({ ...f, t: this.track(session, 'download', f.name, f.remote, f.local, f.size) }))
      for (const { remote, local, name, t } of queued) {
        try {
          t.startedAt = Date.now()
          await this.copy(t, sftp.createReadStream(remote), createWriteStream(local))
          summary.done.push(name)
        } catch (e) {
          rmSync(local, { force: true }) // jangan tinggalkan berkas setengah jadi
          this.end(t, (e as Error).message)
          summary.failed.push({ name, error: (e as Error).message })
        }
      }
      return summary
    })
  }

  // ---------- edit di editor eksternal ----------

  edit(sid: string, remote: string): Promise<void> {
    return guard(async () => {
      const session = this.get(sid)
      const { sftp } = session
      const path = cleanPath(remote)
      const st = await call<{ isDirectory(): boolean; size: number }>((cb) => sftp.stat(path, cb))
      if (st.isDirectory()) throw new AppError('INVALID', 'Itu folder, bukan berkas.')
      if (st.size > MAX_EDIT_BYTES) {
        throw new AppError('TOO_LARGE', `Berkas ${Math.round(st.size / 1048576)} MB terlalu besar untuk dibuka di editor (maks 100 MB). Gunakan unduh.`)
      }

      const local = this.localFor(session.label, path)
      if (UNSAFE_LOCAL.test(local)) throw new AppError('INVALID', 'Path folder temp mengandung karakter tidak aman.')
      mkdirSync(dirname(local), { recursive: true })

      unwatchFile(local)
      this.edits.delete(local)
      const t = this.track(session, 'edit', posix.basename(path), path, local, st.size)
      await this.copy(t, sftp.createReadStream(path), createWriteStream(local))

      this.edits.set(local, { key: session.label, remote: path, busy: false, again: false })
      for (const old of [...this.edits.keys()].slice(0, Math.max(0, this.edits.size - MAX_EDITS))) {
        unwatchFile(old)
        this.edits.delete(old)
      }
      watchFile(local, { interval: this.deps.pollMs ?? 700 }, (cur, prev) => {
        if (cur.mtimeMs !== prev.mtimeMs) this.syncBack(local)
      })
      try {
        await this.deps.launchEditor(local)
      } catch (e) {
        unwatchFile(local)
        this.edits.delete(local)
        throw e
      }
    })
  }

  // Mengunggah balik hasil edit; perubahan beruntun digabung (satu unggahan berjalan, sisanya diulang sekali).
  private syncBack(local: string): void {
    const edit = this.edits.get(local)
    if (!edit) return
    if (edit.busy) {
      edit.again = true
      return
    }
    edit.busy = true
    const { remote } = edit
    const finish = (session: Session | null, ok: boolean, error?: string) => {
      edit.busy = false
      if (session) {
        session.events.push({ path: remote, ok, error, time: Date.now() })
        if (session.events.length > MAX_EVENTS) session.events.splice(0, session.events.length - MAX_EVENTS)
      }
      if (!ok && (!session || session.background)) this.deps.onBackgroundError?.(remote, error ?? 'Gagal menyimpan.')
      if (edit.again && this.edits.get(local) === edit) {
        edit.again = false
        this.syncBack(local)
      }
    }
    this.sessionFor(edit.key).then(
      (session) => {
        let size = 0
        try {
          size = statSync(local).size
        } catch {
          /* gagal dibaca: dilaporkan oleh pipeline */
        }
        const t = this.track(session, 'save', posix.basename(remote), local, remote, size)
        this.copy(t, createReadStream(local), session.sftp.createWriteStream(remote)).then(
          () => finish(session, true),
          (e: Error) => finish(session, false, e.message)
        )
      },
      (e: Error) => finish(null, false, e.message)
    )
  }

  // ---------- antrean transfer ----------

  private track(session: Session, op: SftpTransferOp, name: string, source: string, dest: string, size: number): SftpTransfer {
    const t: SftpTransfer = { id: this.nextTransfer++, op, name, source, dest, size, transferred: 0, status: 'running', startedAt: Date.now() }
    session.transfers.push(t)
    while (session.transfers.length > MAX_TRANSFERS) {
      const i = session.transfers.findIndex((x) => x.status !== 'running')
      if (i < 0) break
      session.transfers.splice(i, 1)
    }
    return t
  }

  private end(t: SftpTransfer, error?: string): void {
    if (t.status !== 'running') return
    t.status = error === undefined ? 'done' : 'error'
    if (error !== undefined) t.error = error
    t.endedAt = Date.now()
  }

  // pipeline sambil menghitung byte yang lewat untuk progres.
  private async copy(t: SftpTransfer, from: Readable, to: NodeJS.WritableStream): Promise<void> {
    from.on('data', (chunk: Buffer) => {
      t.transferred += chunk.length
      if (t.transferred > t.size) t.size = t.transferred
    })
    try {
      await pipeline(from, to)
      this.end(t)
    } catch (e) {
      this.end(t, (e as Error).message)
      throw e
    }
  }

  // Salinan antrean (terlama dulu) untuk ditampilkan.
  transfers(sid: string): SftpTransfer[] {
    return this.get(sid).transfers.map((t) => ({ ...t }))
  }

  // Membuang baris yang sudah selesai/gagal; yang masih berjalan tetap.
  clearTransfers(sid: string): void {
    const s = this.get(sid)
    s.transfers = s.transfers.filter((t) => t.status === 'running')
  }

  events(sid: string): SftpEvent[] {
    const s = this.get(sid)
    const out = s.events
    s.events = []
    return out
  }
}
