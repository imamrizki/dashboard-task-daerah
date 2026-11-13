import { readFileSync, statSync } from 'node:fs'
import { connect as tcpConnect } from 'node:net'
import { Client } from 'ssh2'
import type { HostProbe, TestResult } from '../../shared/types'
import { AppError } from './errors'

export const validHost = (h: unknown): h is string => typeof h === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(h)
export const validPort = (p: unknown): boolean => Number.isInteger(Number(p)) && Number(p) > 0 && Number(p) < 65536
export const validUser = (u: unknown): u is string => typeof u === 'string' && /^[A-Za-z0-9_][A-Za-z0-9._@-]*$/.test(u)

// Sidik jari host key (TOFU): dicatat saat pertama konek, koneksi ditolak bila berubah.
export interface KnownHostsStore {
  load(): Record<string, string>
  save(hosts: Record<string, string>): void
}

export interface ConnectOpts {
  host: string
  port: number
  username: string
  password?: string
  privateKey?: Buffer
  passphrase?: string
  readyTimeout?: number
}

export function connectSsh(opts: ConnectOpts, store: KnownHostsStore): Promise<Client> {
  return new Promise((resolve, reject) => {
    const conn = new Client()
    const hostId = `${opts.host}:${opts.port}`
    const state = { mismatch: false, fingerprint: '' }
    let settled = false
    const fail = (err: AppError) => {
      if (settled) return
      settled = true
      try {
        conn.end()
      } catch {
        /* abaikan */
      }
      reject(err)
    }

    conn.on('ready', () => {
      if (settled) return
      settled = true
      resolve(conn)
    })
    conn.on('error', (err: Error & { level?: string }) => {
      if (state.mismatch) {
        return fail(new AppError('SSH_HOSTKEY', `Host key ${hostId} berubah (SHA256 ${state.fingerprint}). Kemungkinan server diganti atau ada penyadapan.`))
      }
      if (err.level === 'client-authentication') {
        return fail(new AppError('SSH_AUTH', 'Autentikasi gagal (username/password/key salah).'))
      }
      fail(new AppError('SSH_CONNECT', `Koneksi gagal: ${err.message}`))
    })
    conn.on('keyboard-interactive', (_name, _instr, _lang, prompts, finish) => finish(prompts.map(() => opts.password ?? '')))

    conn.connect({
      host: opts.host,
      port: opts.port,
      username: opts.username,
      password: opts.password || undefined,
      privateKey: opts.privateKey,
      passphrase: opts.passphrase || undefined,
      tryKeyboard: !!opts.password,
      readyTimeout: opts.readyTimeout ?? 15000,
      keepaliveInterval: 15000,
      hostHash: 'sha256',
      hostVerifier: (hash: string) => {
        const known = store.load()
        state.fingerprint = hash
        if (!known[hostId]) {
          known[hostId] = hash
          store.save(known)
          return true
        }
        if (known[hostId] === hash) return true
        state.mismatch = true
        return false
      }
    })
  })
}

export interface TestCred {
  username: string
  password: string
  privateKeyPath: string
  passphrase: string
}

const MAX_KEY_BYTES = 1024 * 1024

export function readPrivateKey(path: string): Buffer {
  try {
    if (statSync(path).size > MAX_KEY_BYTES) throw new Error('terlalu besar')
    return readFileSync(path)
  } catch {
    throw new AppError('INVALID', `Private key tidak bisa dibaca: ${path}`)
  }
}

// Satu percobaan login per host (tanpa membuka SFTP/shell).
export async function testHost(id: string, cred: TestCred | null, store: KnownHostsStore): Promise<TestResult> {
  const m = /^(.+):(\d{1,5})$/.exec(id)
  if (!m || !validHost(m[1]) || !validPort(m[2])) return { status: 'error', message: 'ID host tidak valid.' }
  if (!cred || (!cred.password && !cred.privateKeyPath)) return { status: 'nocred', message: 'Belum ada kredensial.' }
  if (!validUser(cred.username)) return { status: 'error', message: 'Username belum diisi / tidak valid.' }

  let privateKey: Buffer | undefined
  if (cred.privateKeyPath) {
    try {
      privateKey = readPrivateKey(cred.privateKeyPath)
    } catch (e) {
      return { status: 'error', message: (e as Error).message }
    }
  }

  const t0 = Date.now()
  try {
    const conn = await connectSsh(
      { host: m[1], port: Number(m[2]), username: cred.username, password: cred.password, privateKey, passphrase: cred.passphrase, readyTimeout: 8000 },
      store
    )
    conn.end()
    return { status: 'ok', ms: Date.now() - t0 }
  } catch (e) {
    const err = e as AppError
    const status = err.code === 'SSH_AUTH' ? 'auth' : err.code === 'SSH_HOSTKEY' ? 'hostkey' : 'unreachable'
    return { status, message: err.message }
  }
}

// Cek keterjangkauan TCP saja (tanpa login), agar tidak memicu lockout di server.
export async function probeHosts(hosts: HostProbe[], concurrency = 24, timeoutMs = 2500): Promise<Record<string, boolean>> {
  const valid = hosts.slice(0, 500).filter((h) => validHost(h.ip) && validPort(h.port))
  const results: Record<string, boolean> = {}
  const probe = (h: HostProbe) =>
    new Promise<boolean>((resolve) => {
      const sock = tcpConnect({ host: h.ip, port: Number(h.port) })
      const done = (ok: boolean) => {
        sock.destroy()
        resolve(ok)
      }
      sock.setTimeout(timeoutMs)
      sock.once('connect', () => done(true))
      sock.once('timeout', () => done(false))
      sock.once('error', () => done(false))
    })
  let next = 0
  const worker = async () => {
    while (next < valid.length) {
      const h = valid[next++]
      results[`${h.ip}:${h.port}`] = await probe(h)
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, valid.length) }, worker))
  return results
}
