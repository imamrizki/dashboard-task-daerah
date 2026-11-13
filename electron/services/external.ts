import { shell } from 'electron'
import { AppError } from './errors'

// Hanya http/https yang boleh dibuka di browser sistem (bukan file:, javascript:, atau skema aplikasi lain).
export function isSafeExternal(raw: string): boolean {
  try {
    const u = new URL(raw)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

export async function openExternal(raw: string): Promise<void> {
  if (!isSafeExternal(raw)) throw new AppError('INVALID', 'Hanya tautan http/https yang boleh dibuka.')
  await shell.openExternal(raw)
}
