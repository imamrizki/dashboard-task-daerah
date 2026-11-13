import { powerMonitor } from 'electron'
import type { TestResult, VaultState } from '../../shared/types'
import { AppError } from './errors'
import { probeHosts, testHost, validHost, validPort, validUser, type KnownHostsStore } from './ssh'
import { dataFile, readJson, writeJson } from './storage'
import { Vault } from './vault'

// Vault terkunci otomatis bila tidak ada aktivitas pengguna selama VAULT_IDLE_MIN menit (default 5).
const IDLE_MS = (Number(process.env['VAULT_IDLE_MIN']) || 5) * 60 * 1000
const MAX_TEST_BATCH = 16

let vault: Vault | null = null
let lastActivity = Date.now()

const getVault = (): Vault => (vault ??= new Vault(dataFile('vault.enc')))

export const knownHosts: KnownHostsStore = {
  load: () => readJson<Record<string, string>>('known_hosts.json') ?? {},
  save: (hosts) => writeJson('known_hosts.json', hosts)
}

// Panggilan IPC pengguna (selain polling status) menunda auto-lock.
export const touch = (): void => {
  lastActivity = Date.now()
}

export function state(): VaultState {
  const v = getVault()
  const unlocked = v.isUnlocked()
  return { exists: v.exists(), unlocked, msLeft: unlocked ? Math.max(0, IDLE_MS - (Date.now() - lastActivity)) : 0 }
}

export function unlock(password: string): VaultState {
  const v = getVault()
  if (typeof password !== 'string') throw new AppError('INVALID', 'Password tidak valid.')
  if (v.exists()) v.unlock(password)
  else v.create(password)
  touch()
  return state()
}

export function lock(): VaultState {
  getVault().lock()
  return state()
}

// Semua operasi di bawah ini mensyaratkan vault terbuka (Vault melempar VAULT_LOCKED bila tidak).
export const list = () => getVault().list()

export function reveal(id: string) {
  const c = getVault().get(String(id))
  if (!c) throw new AppError('INVALID', 'Tidak ada kredensial tersimpan.')
  return { username: c.username, password: c.password, passphrase: c.passphrase }
}

const validId = (id: unknown): id is string => {
  const m = typeof id === 'string' ? /^(.+):(\d{1,5})$/.exec(id) : null
  return !!m && validHost(m[1]) && validPort(m[2])
}

function checkPatch(p: { username?: string; password?: string; privateKeyPath?: string; passphrase?: string }): void {
  if (p.username && !validUser(p.username)) throw new AppError('INVALID', 'Username tidak valid.')
  for (const k of ['username', 'password', 'privateKeyPath', 'passphrase'] as const) {
    const v = p[k]
    if (v !== undefined && (typeof v !== 'string' || v.length > 2000)) throw new AppError('INVALID', 'Nilai kredensial tidak valid.')
  }
}

export function bulkSet(ids: string[], patch: Parameters<typeof checkPatch>[0]): { count: number } {
  if (!Array.isArray(ids) || ids.length === 0) throw new AppError('INVALID', 'Tidak ada server yang dipilih.')
  if (!ids.every(validId)) throw new AppError('INVALID', 'ID host tidak valid.')
  checkPatch(patch)
  getVault().merge(ids, patch)
  return { count: ids.length }
}

export function importEntries(entries: (Parameters<typeof checkPatch>[0] & { id: string })[]): { count: number; skipped: string[] } {
  const v = getVault()
  v.list() // pastikan terbuka sebelum memproses
  const skipped: string[] = []
  const ok: typeof entries = []
  for (const e of Array.isArray(entries) ? entries : []) {
    try {
      if (!validId(e?.id)) throw new Error('id')
      checkPatch(e)
      ok.push(e)
    } catch {
      skipped.push(typeof e?.id === 'string' ? e.id : '(tanpa host)')
    }
  }
  // Satu kali simpan per entri unik agar patch berbeda per host tetap benar.
  for (const e of ok) v.merge([e.id], e)
  return { count: ok.length, skipped }
}

export function remove(ids: string[]): true {
  if (!Array.isArray(ids)) throw new AppError('INVALID', 'Daftar ID tidak valid.')
  getVault().deleteMany(ids.map(String))
  return true
}

export function changePassword(oldPassword: string, newPassword: string): true {
  getVault().changePassword(String(oldPassword ?? ''), String(newPassword ?? ''))
  return true
}

export async function testHosts(ids: string[]): Promise<Record<string, TestResult>> {
  const v = getVault()
  v.list()
  const batch = (Array.isArray(ids) ? ids : []).slice(0, MAX_TEST_BATCH).map(String)
  const results: Record<string, TestResult> = {}
  await Promise.all(
    batch.map(async (id) => {
      results[id] = await testHost(id, validId(id) ? v.get(id) : null, knownHosts)
    })
  )
  return results
}

export function forgetHostKey(id: string): true {
  if (!validId(id)) throw new AppError('INVALID', 'ID host tidak valid.')
  const known = knownHosts.load()
  delete known[id]
  knownHosts.save(known)
  return true
}

export const checkHosts = probeHosts

// Dipakai SFTP: kredensial hanya boleh dibaca main process saat vault terbuka.
export function requireUnlocked(): void {
  getVault().list()
}

export const getCred = (id: string) => getVault().get(id)

export function saveCred(id: string, cred: { username: string; password: string; privateKeyPath: string; passphrase: string }): void {
  getVault().merge([id], cred)
}

// Timer auto-lock + kunci saat layar Windows dikunci / komputer tidur.
export function startVaultTimers(): void {
  setInterval(() => {
    const v = getVault()
    if (v.isUnlocked() && Date.now() - lastActivity > IDLE_MS) {
      v.lock()
      console.log('Vault dikunci otomatis (idle).')
    }
  }, 10_000).unref()
  powerMonitor.on('lock-screen', () => getVault().lock())
  powerMonitor.on('suspend', () => getVault().lock())
}
