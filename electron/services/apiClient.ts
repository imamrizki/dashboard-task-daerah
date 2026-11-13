import type { AuthMode } from '../../shared/types'
import { AppError } from './errors'

export interface ClientConfig {
  endpoint: string
  username: string
  password: string
  authMode: AuthMode
  pageParam: string
  limitParam: string
  pageSize: number
  timeoutMs: number
}

export interface PageResult {
  data: unknown[]
  total: number | undefined
  page: number | undefined
  limit: number | undefined
}

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>

const MAX_PAGES = 200

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}

// Credential tidak boleh ada di URL (tercatat di log akses server dan riwayat).
export function validateEndpoint(endpoint: string): URL {
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    throw new AppError('INVALID', 'URL endpoint tidak valid.')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new AppError('INVALID', 'URL endpoint harus diawali http:// atau https://.')
  }
  if (url.username || url.password || url.searchParams.has('user') || url.searchParams.has('pass')) {
    throw new AppError('INVALID', 'Jangan menaruh user/password di URL. Isi di kolom credential.')
  }
  return url
}

export async function fetchPage(cfg: ClientConfig, page: number, limit: number, fetchFn: FetchFn): Promise<PageResult> {
  const url = validateEndpoint(cfg.endpoint)
  url.searchParams.set(cfg.pageParam, String(page))
  url.searchParams.set(cfg.limitParam, String(limit))

  const headers: Record<string, string> = { Accept: 'application/json' }
  let method = 'GET'
  let body: string | undefined

  if (cfg.authMode === 'basic') {
    headers.Authorization = 'Basic ' + Buffer.from(`${cfg.username}:${cfg.password}`, 'utf8').toString('base64')
  } else if (cfg.authMode === 'json') {
    method = 'POST'
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify({ user: cfg.username, pass: cfg.password })
  } else {
    method = 'POST'
    headers['Content-Type'] = 'application/x-www-form-urlencoded'
    body = new URLSearchParams({ user: cfg.username, pass: cfg.password }).toString()
  }

  let res: Response
  try {
    // redirect: 'error' agar credential tidak ikut terkirim ke host lain.
    res = await fetchFn(url.toString(), { method, headers, body, redirect: 'error', signal: AbortSignal.timeout(cfg.timeoutMs) })
  } catch (err) {
    const e = err as { name?: string; message?: string; cause?: { code?: string } }
    if (e.name === 'TimeoutError' || e.name === 'AbortError') {
      throw new AppError('TIMEOUT', `Server tidak merespons dalam ${Math.round(cfg.timeoutMs / 1000)} detik.`)
    }
    throw new AppError('NETWORK', `Tidak bisa menghubungi server (${e.cause?.code ?? e.message ?? 'error jaringan'}).`)
  }

  if (res.status === 401) {
    throw new AppError('AUTH', 'Credential salah atau akun nonaktif (HTTP 401).')
  }
  if (!res.ok) {
    throw new AppError('HTTP', `Server membalas HTTP ${res.status}.`)
  }

  let payload: unknown
  try {
    payload = await res.json()
  } catch {
    throw new AppError('BAD_RESPONSE', 'Respons server bukan JSON yang valid.')
  }
  if (typeof payload !== 'object' || payload === null) {
    throw new AppError('BAD_RESPONSE', 'Format respons tidak dikenali.')
  }
  const p = payload as Record<string, unknown>
  if (p.ok === false) {
    throw new AppError('BAD_RESPONSE', `Server menolak permintaan (code ${num(p.code) ?? '?'}).`)
  }
  if (!Array.isArray(p.data)) {
    throw new AppError('BAD_RESPONSE', 'Respons tidak memuat daftar "data".')
  }
  return { data: p.data, total: num(p.total), page: num(p.page), limit: num(p.limit) }
}

// Mengambil seluruh halaman. Gagal di tengah jalan = lempar error (dataset lama tidak diganti).
// Berhenti segera pada 401: server menunda credential salah, dan pengulangan bisa memicu brute-force guard.
export async function fetchAllPages(
  cfg: ClientConfig,
  fetchFn: FetchFn,
  onProgress?: (done: number, total: number | undefined) => void
): Promise<{ items: unknown[]; total: number }> {
  const items: unknown[] = []
  let page = 1

  for (;;) {
    const r = await fetchPage(cfg, page, cfg.pageSize, fetchFn)
    if (r.page !== undefined && r.page !== page) {
      throw new AppError('PAGING', `Server mengembalikan halaman ${r.page}, bukan ${page}. Periksa nama parameter halaman di Pengaturan.`)
    }
    items.push(...r.data)
    onProgress?.(items.length, r.total)

    if (r.total !== undefined) {
      if (items.length >= r.total) return { items, total: r.total }
      if (r.data.length === 0) {
        throw new AppError('INCOMPLETE', `Data tidak lengkap: ${items.length} dari ${r.total} entri.`)
      }
    } else {
      const used = r.limit ?? cfg.pageSize
      if (r.data.length === 0 || r.data.length < used) return { items, total: items.length }
    }

    page++
    if (page > MAX_PAGES) throw new AppError('PAGING', 'Terlalu banyak halaman, sinkron dihentikan.')
  }
}
