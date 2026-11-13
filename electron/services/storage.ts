import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AppError } from './errors'

export function dataFile(name: string): string {
  const dir = app.getPath('userData')
  mkdirSync(dir, { recursive: true })
  return join(dir, name)
}

function writeAtomic(file: string, data: string | Buffer): void {
  const tmp = file + '.tmp'
  writeFileSync(tmp, data)
  renameSync(tmp, file)
}

// Teks biasa (non-rahasia).
export function readJson<T>(name: string): T | null {
  const file = dataFile(name)
  if (!existsSync(file)) return null
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T
  } catch {
    return null
  }
}

export function writeJson(name: string, value: unknown): void {
  writeAtomic(dataFile(name), JSON.stringify(value, null, 2))
}

// Terenkripsi dengan DPAPI Windows (terikat akun Windows pengguna). Tidak pernah jatuh ke teks polos.
function requireEncryption(): void {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new AppError('STORAGE', 'Penyimpanan terenkripsi OS tidak tersedia, data rahasia tidak dapat disimpan.')
  }
}

export function readEncrypted<T>(name: string): T | null {
  const file = dataFile(name)
  if (!existsSync(file)) return null
  requireEncryption()
  try {
    return JSON.parse(safeStorage.decryptString(readFileSync(file))) as T
  } catch {
    return null
  }
}

export function writeEncrypted(name: string, value: unknown): void {
  requireEncryption()
  writeAtomic(dataFile(name), safeStorage.encryptString(JSON.stringify(value)))
}
