import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { Result, SettingsInput } from '../../shared/types'
import { AppError } from '../services/errors'
import { openExternal } from '../services/external'
import { getView, saveSettings } from '../services/settings'
import { loadDataset, runSync, testConnection } from '../services/sync'

const DEV_URL = process.env['ELECTRON_RENDERER_URL']

// Hanya halaman aplikasi sendiri yang boleh memanggil IPC.
function assertSender(e: IpcMainInvokeEvent): void {
  const url = e.senderFrame?.url ?? ''
  const ok = DEV_URL ? url.startsWith(DEV_URL) : url.startsWith('file://')
  if (!ok) throw new AppError('FORBIDDEN', 'Pengirim IPC tidak diizinkan.')
}

function handle<A extends unknown[], T>(channel: string, fn: (...args: A) => T | Promise<T>): void {
  ipcMain.handle(channel, async (e, ...args): Promise<Result<T>> => {
    try {
      assertSender(e)
      return { ok: true, data: await fn(...(args as A)) }
    } catch (err) {
      if (err instanceof AppError) return { ok: false, code: err.code, message: err.message }
      console.error(`[ipc ${channel}]`, err)
      return { ok: false, code: 'UNKNOWN', message: 'Terjadi kesalahan internal.' }
    }
  })
}

export function registerIpc(): void {
  handle('settings:get', () => getView())
  handle('settings:save', (input: SettingsInput) => saveSettings(input))
  handle('settings:test', (input: SettingsInput) => testConnection(input))
  handle('sync:run', () => runSync())
  handle('dataset:get', () => loadDataset())
  handle('shell:openExternal', async (url: string) => {
    await openExternal(String(url))
    return true as const
  })
}
