import { BrowserWindow, clipboard, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { writeFileSync } from 'node:fs'
import type { HostProbe, Result, SettingsInput, VaultPatch } from '../../shared/types'
import * as V from '../services/vaultService'
import { AppError } from '../services/errors'
import { openExternal } from '../services/external'
import { getView, saveSettings } from '../services/settings'
import { loadDataset, runSync, testConnection } from '../services/sync'

const DEV_URL = process.env['ELECTRON_RENDERER_URL']
const MAX_CLIPBOARD = 10_000
const MAX_CSV = 20 * 1024 * 1024

// Hanya halaman aplikasi sendiri yang boleh memanggil IPC.
function assertSender(e: IpcMainInvokeEvent): void {
  const url = e.senderFrame?.url ?? ''
  const ok = DEV_URL ? url.startsWith(DEV_URL) : url.startsWith('file://')
  if (!ok) throw new AppError('FORBIDDEN', 'Pengirim IPC tidak diizinkan.')
}

function handle<A extends unknown[], T>(channel: string, fn: (e: IpcMainInvokeEvent, ...args: A) => T | Promise<T>): void {
  ipcMain.handle(channel, async (e, ...args): Promise<Result<T>> => {
    try {
      assertSender(e)
      return { ok: true, data: await fn(e, ...(args as A)) }
    } catch (err) {
      if (err instanceof AppError) return { ok: false, code: err.code, message: err.message }
      console.error(`[ipc ${channel}]`, err)
      return { ok: false, code: 'UNKNOWN', message: 'Terjadi kesalahan internal.' }
    }
  })
}

export function registerIpc(): void {
  V.startVaultTimers()
  handle('settings:get', () => getView())
  handle('settings:save', (_e, input: SettingsInput) => saveSettings(input))
  handle('settings:test', (_e, input: SettingsInput) => testConnection(input))
  handle('sync:run', () => runSync())
  handle('dataset:get', () => loadDataset())

  handle('shell:openExternal', async (_e, url: string) => {
    await openExternal(String(url))
    return true as const
  })

  handle('clipboard:write', (_e, text: string) => {
    if (typeof text !== 'string' || text.length > MAX_CLIPBOARD) throw new AppError('INVALID', 'Teks tidak valid.')
    clipboard.writeText(text)
    return true as const
  })

  // ---- Vault & SSH (semua kecuali state dianggap aktivitas pengguna) ----
  handle('vault:state', () => V.state())
  handle('vault:unlock', (_e, password: string) => (V.touch(), V.unlock(password)))
  handle('vault:lock', () => V.lock())
  handle('vault:list', () => (V.touch(), V.list()))
  handle('vault:reveal', (_e, id: string) => (V.touch(), V.reveal(id)))
  handle('vault:bulkSet', (_e, ids: string[], patch: VaultPatch) => (V.touch(), V.bulkSet(ids, patch)))
  handle('vault:import', (_e, entries: (VaultPatch & { id: string })[]) => (V.touch(), V.importEntries(entries)))
  handle('vault:remove', (_e, ids: string[]) => (V.touch(), V.remove(ids)))
  handle('vault:changePassword', (_e, o: string, n: string) => (V.touch(), V.changePassword(o, n)))
  handle('vault:test', (_e, ids: string[]) => (V.touch(), V.testHosts(ids)))
  handle('vault:forgetHostKey', (_e, id: string) => (V.touch(), V.forgetHostKey(id)))
  handle('hosts:check', (_e, hosts: HostProbe[]) => (V.touch(), V.checkHosts(Array.isArray(hosts) ? hosts : [])))

  // Dialog simpan native; BOM UTF-8 agar Excel membaca karakter non-ASCII dengan benar.
  handle('files:saveCsv', async (e, csv: string) => {
    if (typeof csv !== 'string' || csv.length > MAX_CSV) throw new AppError('INVALID', 'Data CSV tidak valid.')
    const opts = {
      title: 'Simpan daftar sebagai CSV',
      defaultPath: 'daftar-daerah-per-produk.csv',
      filters: [{ name: 'CSV', extensions: ['csv'] }]
    }
    const win = BrowserWindow.fromWebContents(e.sender)
    const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
    if (r.canceled || !r.filePath) return { saved: false }
    writeFileSync(r.filePath, '﻿' + csv, 'utf8')
    return { saved: true, path: r.filePath }
  })
}
