import { createHash, randomBytes } from 'node:crypto'
import { createReadStream, createWriteStream, mkdirSync, rmSync, statSync, unwatchFile, watchFile } from 'node:fs'
import { basename, dirname, join, posix } from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { Client, SFTPWrapper } from 'ssh2'
import type { Readable } from 'node:stream'
import type { SftpEntry, SftpEvent, SftpListing, SftpSession, SftpTransfer, SftpTransferOp, TransferSummary } from '../../shared/types'
import { AppError } from './errors'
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
    rmSync(this.deps.editDir, { recursive: true, force: true })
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

  // Berkas saja; folder dilewati dengan keterangan. Hasil per berkas (satu gagal tidak menghentikan yang lain).
  upload(sid: string, remoteDir: string, localPaths: string[]): Promise<TransferSummary> {
    return guard(async () => {
      const session = this.get(sid)
      const { sftp } = session
      const dir = cleanPath(remoteDir)
      const summary: TransferSummary = { done: [], failed: [] }
      // Semua berkas masuk antrean dulu (menunggu = berjalan dengan 0 byte), lalu diunggah satu per satu.
      const queued = (Array.isArray(localPaths) ? localPaths : []).map((raw) => {
        const local = String(raw)
        const name = basename(local)
        let size = 0
        try {
          size = statSync(local).size
        } catch {
          /* dilaporkan saat gilirannya */
        }
        return { local, name, t: this.track(session, 'upload', name, local, posix.join(dir, name), size) }
      })
      for (const { local, name, t } of queued) {
        try {
          if (!statSync(local).isFile()) throw new Error('Folder tidak didukung (unggah berkas saja).')
          t.startedAt = Date.now()
          await this.copy(t, createReadStream(local), sftp.createWriteStream(posix.join(dir, name)))
          summary.done.push(name)
        } catch (e) {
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
