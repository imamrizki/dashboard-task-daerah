import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fetchAllPages, validateEndpoint, type ClientConfig } from './apiClient'
import { AppError } from './errors'

interface Seen {
  method: string
  url: string
  auth?: string
  body: string
  contentType?: string
}

let server: Server
let base: string
let seen: Seen[]
let handler: (req: IncomingMessage, url: URL, send: (status: number, body?: unknown, headers?: Record<string, string>) => void) => void

beforeEach(async () => {
  seen = []
  server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://x')
      seen.push({
        method: req.method ?? '',
        url: req.url ?? '',
        auth: req.headers.authorization,
        body: Buffer.concat(chunks).toString(),
        contentType: req.headers['content-type']
      })
      handler(req, url, (status, body, headers) => {
        res.writeHead(status, { 'Content-Type': 'application/json', ...headers })
        res.end(body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body))
      })
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/listakses`
})

afterEach(async () => {
  await new Promise<void>((r) => server.close(() => r()))
})

const cfg = (over: Partial<ClientConfig> = {}): ClientConfig => ({
  endpoint: base,
  username: 'budi@example.com',
  password: 'p@ss:word',
  authMode: 'basic',
  pageParam: 'page',
  limitParam: 'limit',
  pageSize: 100,
  timeoutMs: 3000,
  ...over
})

const ALL = Array.from({ length: 245 }, (_, i) => ({ n: i }))
const paged: typeof handler = (_req, url, send) => {
  const page = Number(url.searchParams.get('page'))
  const limit = Number(url.searchParams.get('limit'))
  send(200, { ok: true, code: 200, total: ALL.length, page, limit, data: ALL.slice((page - 1) * limit, page * limit) })
}

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p
  } catch (e) {
    return (e as AppError).code
  }
  return null
}

describe('fetchAllPages', () => {
  it('mengambil semua halaman dengan HTTP Basic (credential tidak di URL)', async () => {
    handler = paged
    const r = await fetchAllPages(cfg(), fetch)
    expect(r.total).toBe(245)
    expect(r.items).toHaveLength(245)
    expect(seen.map((s) => s.url)).toEqual([
      '/api/listakses?page=1&limit=100',
      '/api/listakses?page=2&limit=100',
      '/api/listakses?page=3&limit=100'
    ])
    const expected = 'Basic ' + Buffer.from('budi@example.com:p@ss:word').toString('base64')
    expect(seen.every((s) => s.auth === expected && s.method === 'GET')).toBe(true)
    expect(seen.some((s) => s.url.includes('p%40ss') || s.url.includes('budi'))).toBe(false)
  })

  it('mode json: POST dengan body {user, pass}', async () => {
    handler = paged
    await fetchAllPages(cfg({ authMode: 'json', pageSize: 500 }), fetch)
    expect(seen).toHaveLength(1)
    expect(seen[0].method).toBe('POST')
    expect(seen[0].contentType).toContain('application/json')
    expect(JSON.parse(seen[0].body)).toEqual({ user: 'budi@example.com', pass: 'p@ss:word' })
    expect(seen[0].auth).toBeUndefined()
  })

  it('mode form: POST urlencoded', async () => {
    handler = paged
    await fetchAllPages(cfg({ authMode: 'form', pageSize: 500 }), fetch)
    expect(seen[0].contentType).toContain('application/x-www-form-urlencoded')
    const p = new URLSearchParams(seen[0].body)
    expect(p.get('user')).toBe('budi@example.com')
    expect(p.get('pass')).toBe('p@ss:word')
  })

  it('401 -> AUTH dan berhenti tanpa mengulang', async () => {
    handler = (_r, _u, send) => send(401, { ok: false, code: 401 })
    expect(await codeOf(fetchAllPages(cfg(), fetch))).toBe('AUTH')
    expect(seen).toHaveLength(1)
  })

  it('HTTP 500 -> HTTP', async () => {
    handler = (_r, _u, send) => send(500, { ok: false })
    expect(await codeOf(fetchAllPages(cfg(), fetch))).toBe('HTTP')
  })

  it('respons bukan JSON -> BAD_RESPONSE', async () => {
    handler = (_r, _u, send) => send(200, '<html>oops</html>')
    expect(await codeOf(fetchAllPages(cfg(), fetch))).toBe('BAD_RESPONSE')
  })

  it('ok:false atau data bukan array -> BAD_RESPONSE', async () => {
    handler = (_r, _u, send) => send(200, { ok: false, code: 403 })
    expect(await codeOf(fetchAllPages(cfg(), fetch))).toBe('BAD_RESPONSE')
    handler = (_r, _u, send) => send(200, { ok: true, data: 'x' })
    expect(await codeOf(fetchAllPages(cfg(), fetch))).toBe('BAD_RESPONSE')
  })

  it('server mengabaikan parameter halaman -> PAGING', async () => {
    handler = (_r, _u, send) => send(200, { ok: true, total: 245, page: 1, limit: 100, data: ALL.slice(0, 100) })
    expect(await codeOf(fetchAllPages(cfg(), fetch))).toBe('PAGING')
  })

  it('halaman kosong sebelum total tercapai -> INCOMPLETE', async () => {
    handler = (_r, url, send) => {
      const page = Number(url.searchParams.get('page'))
      send(200, { ok: true, total: 245, page, limit: 100, data: page === 1 ? ALL.slice(0, 100) : [] })
    }
    expect(await codeOf(fetchAllPages(cfg(), fetch))).toBe('INCOMPLETE')
  })

  it('tanpa field total: berhenti saat halaman tidak penuh', async () => {
    handler = (_r, url, send) => {
      const page = Number(url.searchParams.get('page'))
      send(200, { ok: true, page, data: ALL.slice((page - 1) * 100, page * 100) })
    }
    const r = await fetchAllPages(cfg(), fetch)
    expect(r.items).toHaveLength(245)
  })

  it('redirect tidak diikuti (credential tidak bocor ke host lain) -> NETWORK', async () => {
    handler = (_r, _u, send) => send(302, '', { Location: 'http://127.0.0.1:1/' })
    expect(await codeOf(fetchAllPages(cfg(), fetch))).toBe('NETWORK')
    expect(seen).toHaveLength(1)
  })

  it('timeout -> TIMEOUT', async () => {
    handler = () => {
      /* sengaja tidak membalas */
    }
    expect(await codeOf(fetchAllPages(cfg({ timeoutMs: 150 }), fetch))).toBe('TIMEOUT')
  })

  it('host tidak terjangkau -> NETWORK', async () => {
    expect(await codeOf(fetchAllPages(cfg({ endpoint: 'http://127.0.0.1:1/api' }), fetch))).toBe('NETWORK')
  })
})

describe('validateEndpoint', () => {
  it('menolak skema non-http dan credential di URL', () => {
    expect(() => validateEndpoint('ftp://x/y')).toThrow(AppError)
    expect(() => validateEndpoint('not a url')).toThrow(AppError)
    expect(() => validateEndpoint('http://u:p@host/api')).toThrow(AppError)
    expect(() => validateEndpoint('http://host/api?user=a&pass=b')).toThrow(AppError)
    expect(validateEndpoint('http://vtax-sync-tool-v3.test/api/listakses').hostname).toBe('vtax-sync-tool-v3.test')
  })
})
