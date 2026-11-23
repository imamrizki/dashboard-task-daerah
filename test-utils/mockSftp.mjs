// Server SSH + SFTP tiruan di memori, hanya untuk tes (vitest dan e2e). Bukan bagian aplikasi.
import { createRequire } from 'node:module'
import { posix } from 'node:path'

const require = createRequire(import.meta.url)
const { Server, utils } = require('ssh2')
const { STATUS_CODE: S, OPEN_MODE: M } = utils.sftp

// ssh2.generateKeyPairSync('ed25519') kadang (sekitar 0,25%) menghasilkan kunci yang tidak bisa diparse oleh ssh2
// sendiri ("Malformed OpenSSH private key"), yang membuat tes acak-acakan gagal. Buat ulang sampai valid.
export function generateHostKey() {
  for (let i = 0; i < 20; i++) {
    const key = utils.generateKeyPairSync('ed25519').private
    if (!(utils.parseKey(key) instanceof Error)) return key
  }
  throw new Error('Gagal membuat host key yang valid')
}

const DIR = 0o040000
const FILE = 0o100000
const LINK = 0o120000

export async function startMockSftp({ user = 'tim', pass = 'pw-benar', home = '/home/tim' } = {}) {
  const nodes = new Map()
  const handles = new Map()
  let nextHandle = 1
  const now = () => Math.floor(Date.now() / 1000)

  const mkdirp = (p) => {
    let cur = ''
    for (const part of p.split('/').filter(Boolean)) {
      cur += '/' + part
      if (!nodes.has(cur)) nodes.set(cur, { type: 'dir', mode: 0o755, mtime: now() })
    }
    if (!nodes.has('/')) nodes.set('/', { type: 'dir', mode: 0o755, mtime: now() })
  }
  const put = (p, content, mode = 0o644) => {
    mkdirp(posix.dirname(p))
    nodes.set(p, { type: 'file', data: Buffer.from(content), mode, mtime: now() })
  }
  const link = (p, target) => {
    mkdirp(posix.dirname(p))
    nodes.set(p, { type: 'link', target, mode: 0o777, mtime: now() })
  }
  mkdirp(home)

  const resolveNode = (p, follow) => {
    let n = nodes.get(p)
    if (follow && n?.type === 'link') n = nodes.get(posix.resolve(posix.dirname(p), n.target))
    return n
  }
  const attrsOf = (n) => ({
    mode: (n.type === 'dir' ? DIR : n.type === 'link' ? LINK : FILE) | n.mode,
    uid: n.uid ?? 1000,
    gid: n.gid ?? 1000,
    size: n.type === 'file' ? n.data.length : 4096,
    atime: n.mtime,
    mtime: n.mtime
  })
  const NAMES = { 0: 'root', 33: 'www-data', 1000: 'tim' }
  const longOf = (n, name) => `${n.type === 'dir' ? 'd' : '-'}rw-r--r--    1 ${NAMES[n.uid ?? 1000] ?? n.uid} ${NAMES[n.gid ?? 1000] ?? n.gid} 4096 Jan  1 00:00 ${name}`
  const norm = (p) => posix.resolve(home, p)
  // Simulasi izin: /root tidak boleh ditulis.
  const denied = (p) => p === '/root' || p.startsWith('/root/')
  const children = (p) => [...nodes.keys()].filter((k) => k !== p && posix.dirname(k) === p)

  const log = { logins: [], ops: [] }

  const server = new Server({ hostKeys: [generateHostKey()] }, (client) => {
    client.on('authentication', (ctx) => {
      if (ctx.method === 'password') log.logins.push(ctx.username)
      if (ctx.method === 'password' && ctx.username === user && ctx.password === pass) return ctx.accept()
      ctx.reject(['password'])
    })
    client.on('error', () => {})
    client.on('ready', () => {
      client.on('session', (accept) => {
        const session = accept()
        // Perintah jarak jauh tiruan (dipakai tes terminal dengan ssh.exe asli): membalas "ran:<perintah>".
        session.on('exec', (acceptExec, _reject, info) => {
          const ch = acceptExec()
          log.ops.push(['EXEC', info.command])
          ch.write(`ran:${info.command}\n`)
          ch.exit(0)
          ch.end()
        })
        // Sesi interaktif tiruan (tes peluncuran terminal): langsung selesai dengan kode 0.
        session.on('pty', (acceptPty) => acceptPty())
        session.on('shell', (acceptShell) => {
          const ch = acceptShell()
          log.ops.push(['SHELL', ''])
          ch.write('mock shell\r\n')
          ch.exit(0)
          ch.end()
        })
        session.on('sftp', (accept2) => {
          const sftp = accept2()
          const st = (id, code) => sftp.status(id, code)
          const key = (h) => h.toString()

          sftp.on('REALPATH', (id, p) => {
            const r = norm(p)
            sftp.name(id, [{ filename: r, longname: r, attrs: {} }])
          })
          const stat = (follow) => (id, p) => {
            const n = resolveNode(norm(p), follow)
            n ? sftp.attrs(id, attrsOf(n)) : st(id, S.NO_SUCH_FILE)
          }
          sftp.on('STAT', stat(true))
          sftp.on('LSTAT', stat(false))
          sftp.on('FSTAT', (id, h) => {
            const hd = handles.get(key(h))
            const n = hd && nodes.get(hd.path)
            n ? sftp.attrs(id, attrsOf(n)) : st(id, S.FAILURE)
          })
          sftp.on('OPENDIR', (id, p) => {
            const path = norm(p)
            const n = nodes.get(path)
            if (!n || n.type !== 'dir') return st(id, S.NO_SUCH_FILE)
            const k = String(nextHandle++)
            handles.set(k, { kind: 'dir', path, done: false })
            sftp.handle(id, Buffer.from(k))
          })
          sftp.on('READDIR', (id, h) => {
            const hd = handles.get(key(h))
            if (!hd || hd.done) return st(id, S.EOF)
            hd.done = true
            const list = children(hd.path).map((c) => ({ filename: posix.basename(c), longname: longOf(nodes.get(c), posix.basename(c)), attrs: attrsOf(nodes.get(c)) }))
            list.length ? sftp.name(id, list) : st(id, S.EOF)
          })
          sftp.on('OPEN', (id, filename, flags) => {
            const path = norm(filename)
            log.ops.push(['OPEN', path])
            const writing = flags & (M.WRITE | M.CREAT | M.TRUNC)
            if (writing && denied(path)) return st(id, S.PERMISSION_DENIED)
            let n = nodes.get(path)
            if (!n && flags & M.CREAT) {
              mkdirp(posix.dirname(path))
              n = { type: 'file', data: Buffer.alloc(0), mode: 0o644, mtime: now() }
              nodes.set(path, n)
            }
            if (!n) return st(id, S.NO_SUCH_FILE)
            if (n.type === 'dir') return st(id, S.FAILURE)
            if (flags & M.TRUNC) {
              n.data = Buffer.alloc(0)
              n.mtime = now()
            }
            const k = String(nextHandle++)
            handles.set(k, { kind: 'file', path })
            sftp.handle(id, Buffer.from(k))
          })
          sftp.on('READ', (id, h, offset, length) => {
            const n = nodes.get(handles.get(key(h))?.path)
            if (!n || n.type !== 'file') return st(id, S.FAILURE)
            if (offset >= n.data.length) return st(id, S.EOF)
            sftp.data(id, n.data.subarray(offset, offset + length))
          })
          sftp.on('WRITE', (id, h, offset, data) => {
            const n = nodes.get(handles.get(key(h))?.path)
            if (!n || n.type !== 'file') return st(id, S.FAILURE)
            const buf = Buffer.alloc(Math.max(n.data.length, offset + data.length))
            n.data.copy(buf)
            data.copy(buf, offset)
            n.data = buf
            n.mtime = now()
            st(id, S.OK)
          })
          sftp.on('CLOSE', (id, h) => {
            handles.delete(key(h))
            st(id, S.OK)
          })
          sftp.on('MKDIR', (id, p) => {
            const path = norm(p)
            log.ops.push(['MKDIR', path])
            if (denied(path)) return st(id, S.PERMISSION_DENIED)
            if (nodes.has(path) || !nodes.has(posix.dirname(path))) return st(id, S.FAILURE)
            nodes.set(path, { type: 'dir', mode: 0o755, mtime: now() })
            st(id, S.OK)
          })
          sftp.on('RMDIR', (id, p) => {
            const path = norm(p)
            log.ops.push(['RMDIR', path])
            const n = nodes.get(path)
            if (!n || n.type !== 'dir' || children(path).length) return st(id, S.FAILURE)
            nodes.delete(path)
            st(id, S.OK)
          })
          sftp.on('REMOVE', (id, p) => {
            const path = norm(p)
            log.ops.push(['REMOVE', path])
            if (denied(path)) return st(id, S.PERMISSION_DENIED)
            const n = nodes.get(path)
            if (!n || n.type === 'dir') return st(id, S.FAILURE)
            nodes.delete(path)
            st(id, S.OK)
          })
          sftp.on('RENAME', (id, from, to) => {
            const a = norm(from)
            const b = norm(to)
            if (!nodes.has(a) || nodes.has(b)) return st(id, S.FAILURE)
            for (const k of [...nodes.keys()]) {
              if (k === a || k.startsWith(a + '/')) {
                nodes.set(b + k.slice(a.length), nodes.get(k))
                nodes.delete(k)
              }
            }
            st(id, S.OK)
          })
          sftp.on('SETSTAT', (id, p, attrs) => {
            const n = nodes.get(norm(p))
            if (!n) return st(id, S.NO_SUCH_FILE)
            if (attrs.mode !== undefined) n.mode = attrs.mode & 0o7777
            if (attrs.uid !== undefined) n.uid = attrs.uid
            if (attrs.gid !== undefined) n.gid = attrs.gid
            st(id, S.OK)
          })
        })
      })
    })
  })

  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return {
    port: server.address().port,
    home,
    nodes,
    log,
    put,
    mkdirp,
    link,
    read: (p) => nodes.get(p)?.data?.toString(),
    mode: (p) => nodes.get(p)?.mode,
    owner: (p) => [nodes.get(p)?.uid ?? 1000, nodes.get(p)?.gid ?? 1000],
    setOwner: (p, uid, gid) => Object.assign(nodes.get(p), { uid, gid }),
    exists: (p) => nodes.has(p),
    close: () => new Promise((r) => server.close(() => r()))
  }
}
