import { spawn } from 'node:child_process'
import { connect } from 'node:net'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { startAskpassServer, type AskpassServer } from './askpass'

const helper = join(process.cwd(), 'resources', 'askpass.js')
let srv: AskpassServer | null = null
afterEach(() => srv?.close())

// Meniru helper: kirim {token, kind}, kembalikan balasan mentah.
function ask(pipe: string, payload: string): Promise<string> {
  return new Promise((resolve) => {
    let out = ''
    const s = connect(pipe)
    s.setEncoding('utf8')
    s.on('connect', () => s.write(payload))
    s.on('data', (c: string) => (out += c))
    s.on('error', () => resolve('ERR'))
    s.on('close', () => resolve(out))
  })
}
const req = (token: string, kind: string) => JSON.stringify({ token, kind }) + '\n'

describe('askpass server', () => {
  it('menyajikan password sekali; permintaan kedua ditolak', async () => {
    srv = await startAskpassServer({ password: 'p@ss word!' })
    expect(await ask(srv.pipe, req(srv.token, 'password'))).toBe('OK\np@ss word!')
    expect(await ask(srv.pipe, req(srv.token, 'password'))).toMatch(/^(NO\n|ERR)$/) // server sudah menutup diri
  })

  it('password dan passphrase terpisah, masing-masing sekali; server tutup setelah keduanya terpakai', async () => {
    srv = await startAskpassServer({ password: 'pw', passphrase: 'pp' })
    expect(await ask(srv.pipe, req(srv.token, 'passphrase'))).toBe('OK\npp')
    expect(await ask(srv.pipe, req(srv.token, 'passphrase'))).toBe('NO\n')
    expect(await ask(srv.pipe, req(srv.token, 'password'))).toBe('OK\npw')
    await new Promise((r) => setTimeout(r, 100))
    expect(await ask(srv.pipe, req(srv.token, 'password'))).toBe('ERR')
  })

  it('token salah, kind tidak dikenal, jenis yang tidak ada, dan JSON rusak -> NO tanpa menghabiskan rahasia', async () => {
    srv = await startAskpassServer({ password: 'pw' })
    expect(await ask(srv.pipe, req('x'.repeat(48), 'password'))).toBe('NO\n')
    expect(await ask(srv.pipe, req(srv.token, 'passphrase'))).toBe('NO\n')
    expect(await ask(srv.pipe, req(srv.token, 'apa-saja'))).toBe('NO\n')
    expect(await ask(srv.pipe, 'bukan json\n')).toBe('NO\n')
    // rahasia masih utuh untuk permintaan sah
    expect(await ask(srv.pipe, req(srv.token, 'password'))).toBe('OK\npw')
  })

  it('kedaluwarsa setelah ttl', async () => {
    srv = await startAskpassServer({ password: 'pw' }, 150)
    await new Promise((r) => setTimeout(r, 400))
    expect(await ask(srv.pipe, req(srv.token, 'password'))).toBe('ERR')
  })

  it('close() menutup server dan membuang rahasia', async () => {
    srv = await startAskpassServer({ password: 'pw' })
    srv.close()
    await new Promise((r) => setTimeout(r, 50))
    expect(await ask(srv.pipe, req(srv.token, 'password'))).toBe('ERR')
  })

  it('nama pipe dan token berbeda tiap peluncuran', async () => {
    const a = await startAskpassServer({ password: 'x' })
    const b = await startAskpassServer({ password: 'x' })
    expect(a.pipe).not.toBe(b.pipe)
    expect(a.token).not.toBe(b.token)
    a.close()
    b.close()
  })
})

describe('askpass.js (helper yang dipanggil ssh)', () => {
  // Harus asinkron: server pipe berjalan di proses tes ini, jadi spawnSync akan memblokirnya.
  const run = (env: Record<string, string>, ...prompt: string[]) =>
    new Promise<{ status: number | null; stdout: string }>((resolve) => {
      const child = spawn(process.execPath, [helper, ...prompt], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', ...env }, stdio: ['ignore', 'pipe', 'ignore'] })
      let stdout = ''
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (c: string) => (stdout += c))
      const t = setTimeout(() => child.kill(), 10_000)
      child.on('close', (status) => {
        clearTimeout(t)
        resolve({ status, stdout })
      })
    })

  it('mencetak password untuk prompt password dan passphrase untuk prompt passphrase', async () => {
    srv = await startAskpassServer({ password: 'sandi-saya', passphrase: 'frasa-saya' })
    const env = { DASH_ASKPASS_PIPE: srv.pipe, DASH_ASKPASS_TOKEN: srv.token }
    const a = await run(env, "tim@10.0.0.1's password: ")
    expect(a.status).toBe(0)
    expect(a.stdout).toBe('sandi-saya\n')
    const b = await run(env, 'Enter passphrase for key /x/id_ed25519: ')
    expect(b.stdout).toBe('frasa-saya\n')
  })

  it('tidak menjawab prompt lain (yes/no host key) dan gagal tanpa env/rahasia', async () => {
    srv = await startAskpassServer({ password: 'sandi-saya' })
    const env = { DASH_ASKPASS_PIPE: srv.pipe, DASH_ASKPASS_TOKEN: srv.token }
    const yn = await run(env, 'Are you sure you want to continue connecting (yes/no/[fingerprint])? ')
    expect(yn.status).toBe(1)
    expect(yn.stdout).toBe('')
    expect((await run({ DASH_ASKPASS_PIPE: '', DASH_ASKPASS_TOKEN: '' }, 'password: ')).status).toBe(1)
    // rahasia tidak terpakai oleh prompt yang salah
    expect((await run(env, 'password: ')).stdout).toBe('sandi-saya\n')
  })
})
