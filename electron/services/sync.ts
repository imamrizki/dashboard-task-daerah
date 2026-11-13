import { net } from 'electron'
import type { Dataset, SettingsInput, TestInfo } from '../../shared/types'
import { fetchAllPages, fetchPage, type ClientConfig } from './apiClient'
import { AppError } from './errors'
import { normalizeItems } from './normalize'
import { getApiPassword, loadSettings, resolveInput } from './settings'
import { readEncrypted, writeEncrypted } from './storage'

const DATASET_FILE = 'dataset.enc'

// net.fetch memakai network stack Chromium: mengikuti proxy sistem dan file hosts Windows (host *.test).
const electronFetch = (input: string, init?: RequestInit) => net.fetch(input, init)

function toClientConfig(s: ReturnType<typeof loadSettings>, password: string): ClientConfig {
  return {
    endpoint: s.endpoint,
    username: s.username,
    password,
    authMode: s.authMode,
    pageSize: s.pageSize,
    pageParam: s.pageParam,
    limitParam: s.limitParam,
    timeoutMs: s.timeoutSec * 1000
  }
}

export function loadDataset(): Dataset | null {
  const ds = readEncrypted<Dataset>(DATASET_FILE)
  return ds && ds.version === 1 && Array.isArray(ds.items) ? ds : null
}

let inflight: Promise<Dataset> | null = null

// Satu sinkron pada satu waktu. Dataset lama baru diganti setelah SEMUA halaman berhasil diambil.
export function runSync(): Promise<Dataset> {
  if (inflight) return inflight
  inflight = (async () => {
    const settings = loadSettings()
    const password = getApiPassword()
    if (!settings.endpoint || !settings.username || !password) {
      throw new AppError('NOT_CONFIGURED', 'Endpoint dan credential API belum diatur. Buka Pengaturan.')
    }
    const { items, total } = await fetchAllPages(toClientConfig(settings, password), electronFetch)
    const dataset: Dataset = { version: 1, syncedAt: new Date().toISOString(), total, items: normalizeItems(items) }
    writeEncrypted(DATASET_FILE, dataset)
    return dataset
  })().finally(() => {
    inflight = null
  })
  return inflight
}

// Uji koneksi dengan nilai di form (belum tentu tersimpan): satu request, limit 1.
export async function testConnection(input: SettingsInput): Promise<TestInfo> {
  const { settings, password } = resolveInput(input)
  if (!password) throw new AppError('INVALID', 'Password wajib diisi.')
  const r = await fetchPage(toClientConfig(settings, password), 1, 1, electronFetch)
  return { total: r.total ?? r.data.length }
}
