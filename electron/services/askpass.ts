import { randomBytes, timingSafeEqual } from 'node:crypto'
import { chmodSync } from 'node:fs'
import { createServer, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export type AskpassKind = 'password' | 'passphrase'
export interface AskpassSecrets {
  password?: string
  passphrase?: string
}

export interface AskpassServer {
  pipe: string
  token: string
  close(): void
}

// Nama pipe acak per peluncuran (Windows: named pipe, hanya dapat diakses pengguna yang sama).
export function newPipePath(): string {
  const id = randomBytes(12).toString('hex')
  return process.platform === 'win32' ? `\\\\.\\pipe\\dashboard-daerah-askpass-${id}` : join(tmpdir(), `dd-askpass-${id}.sock`)
}

const eq = (a: string, b: string): boolean => {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

// Menyajikan rahasia ke helper askpass: token acak, tiap jenis (password/passphrase) hanya SEKALI, kedaluwarsa
// setelah ttlMs, dan server menutup dirinya begitu semua rahasia terpakai. Salah password tidak diulang otomatis.
export function startAskpassServer(secrets: AskpassSecrets, ttlMs = 60_000): Promise<AskpassServer> {
  const remaining: Record<AskpassKind, string | undefined> = {
    password: secrets.password || undefined,
    passphrase: secrets.passphrase || undefined
  }
  const token = randomBytes(24).toString('hex')
  const pipe = newPipePath()
  const sockets = new Set<Socket>()
  let timer: ReturnType<typeof setTimeout> | undefined

  const server = createServer((sock) => {
    sockets.add(sock)
    sock.on('close', () => sockets.delete(sock))
    sock.on('error', () => sock.destroy())
    sock.setTimeout(3000, () => sock.destroy())
    let buf = ''
    let handled = false
    sock.setEncoding('utf8')
    sock.on('data', (chunk: string) => {
      if (handled) return
      buf += chunk
      if (buf.length > 1024) return sock.destroy()
      const nl = buf.indexOf('\n')
      if (nl < 0) return
      handled = true
      let reply = 'NO\n'
      try {
        const req = JSON.parse(buf.slice(0, nl)) as { token?: unknown; kind?: unknown }
        const kind = req.kind === 'password' || req.kind === 'passphrase' ? req.kind : null
        if (kind && typeof req.token === 'string' && eq(req.token, token) && remaining[kind] !== undefined) {
          reply = 'OK\n' + remaining[kind]
          remaining[kind] = undefined // sekali pakai
        }
      } catch {
        /* permintaan rusak: jawab NO */
      }
      sock.end(reply)
      if (remaining.password === undefined && remaining.passphrase === undefined) setImmediate(close)
    })
  })

  function close(): void {
    clearTimeout(timer)
    remaining.password = undefined
    remaining.passphrase = undefined
    server.close()
    for (const s of sockets) s.destroy()
  }

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(pipe, () => {
      server.off('error', reject)
      if (process.platform !== 'win32') chmodSync(pipe, 0o600)
      timer = setTimeout(close, ttlMs)
      timer.unref()
      resolve({ pipe, token, close })
    })
  })
}
