import type { AddressInfo } from 'node:net'
import { createServer } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Server } from 'ssh2'
import { generateHostKey } from '../../test-utils/mockSftp.mjs'
import { probeHosts, testHost, validHost, validPort, validUser, type KnownHostsStore, type TestCred } from './ssh'

let server: Server
let port: number
let attempts: { user: string; method: string }[]
let known: Record<string, string>
const store: KnownHostsStore = { load: () => ({ ...known }), save: (h) => (known = { ...h }) }

async function startServer(): Promise<void> {
  server = new Server({ hostKeys: [generateHostKey()] }, (client) => {
    client.on('authentication', (ctx) => {
      attempts.push({ user: ctx.username, method: ctx.method })
      if (ctx.method === 'password' && ctx.username === 'tim' && ctx.password === 'pw-benar') return ctx.accept()
      ctx.reject(['password'])
    })
    client.on('ready', () => undefined)
    client.on('error', () => undefined)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as AddressInfo).port
}

beforeEach(async () => {
  attempts = []
  known = {}
  await startServer()
})
afterEach(async () => {
  await new Promise<void>((r) => server.close(() => r()))
})

const cred = (over: Partial<TestCred> = {}): TestCred => ({ username: 'tim', password: 'pw-benar', privateKeyPath: '', passphrase: '', ...over })

describe('testHost', () => {
  it('login benar -> ok, dan host key dicatat (TOFU)', async () => {
    const r = await testHost(`127.0.0.1:${port}`, cred(), store)
    expect(r.status).toBe('ok')
    expect(known[`127.0.0.1:${port}`]).toMatch(/^[0-9a-f]{64}$/)
  })

  it('password salah -> auth', async () => {
    const r = await testHost(`127.0.0.1:${port}`, cred({ password: 'salah' }), store)
    expect(r.status).toBe('auth')
  })

  it('host key berubah -> hostkey, tanpa mengirim password', async () => {
    known[`127.0.0.1:${port}`] = 'a'.repeat(64)
    const r = await testHost(`127.0.0.1:${port}`, cred(), store)
    expect(r.status).toBe('hostkey')
    expect(attempts.some((a) => a.method === 'password')).toBe(false)
    expect(known[`127.0.0.1:${port}`]).toBe('a'.repeat(64))
  })

  it('port tertutup -> unreachable', async () => {
    const closed = createServer()
    await new Promise<void>((r) => closed.listen(0, '127.0.0.1', r))
    const p = (closed.address() as AddressInfo).port
    await new Promise<void>((r) => closed.close(() => r()))
    expect((await testHost(`127.0.0.1:${p}`, cred(), store)).status).toBe('unreachable')
  })

  it('tanpa kredensial / id & username tidak valid / key tak terbaca', async () => {
    expect((await testHost(`127.0.0.1:${port}`, null, store)).status).toBe('nocred')
    expect((await testHost(`127.0.0.1:${port}`, cred({ password: '' }), store)).status).toBe('nocred')
    expect((await testHost('bukan-id', cred(), store)).status).toBe('error')
    expect((await testHost(`127.0.0.1:${port}`, cred({ username: 'a b;rm' }), store)).status).toBe('error')
    expect((await testHost(`127.0.0.1:${port}`, cred({ password: '', privateKeyPath: 'C:/tidak/ada.pem' }), store)).status).toBe('error')
    expect(attempts).toHaveLength(0)
  })

  it('tepat satu percobaan login per tes (tanpa retry)', async () => {
    await testHost(`127.0.0.1:${port}`, cred({ password: 'salah' }), store)
    expect(attempts.filter((a) => a.method === 'password')).toHaveLength(1)
  })
})

describe('probeHosts', () => {
  it('true untuk port terbuka, false untuk tertutup, host tidak valid diabaikan', async () => {
    const res = await probeHosts([
      { ip: '127.0.0.1', port },
      { ip: '127.0.0.1', port: 1 },
      { ip: 'bad host;x', port: 22 }
    ])
    expect(res[`127.0.0.1:${port}`]).toBe(true)
    expect(res['127.0.0.1:1']).toBe(false)
    expect(Object.keys(res)).toHaveLength(2)
  })
})

describe('validator', () => {
  it('host, port, user', () => {
    expect(validHost('10.0.0.1')).toBe(true)
    expect(validHost('-x')).toBe(false)
    expect(validHost('a b')).toBe(false)
    expect(validPort('22')).toBe(true)
    expect(validPort(0)).toBe(false)
    expect(validPort(70000)).toBe(false)
    expect(validUser('tim_egov')).toBe(true)
    expect(validUser('a@b.id')).toBe(true)
    expect(validUser('x; rm')).toBe(false)
  })
})
