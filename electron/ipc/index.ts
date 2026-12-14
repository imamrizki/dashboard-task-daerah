import { BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, shell, type IpcMainInvokeEvent } from 'electron'
import { writeFileSync } from 'node:fs'
import type { HostProbe, RedmineSettings, RedmineSettingsInput, RedmineUpdate, Result, SettingsInput, SftpConnectReq, VaultPatch } from '../../shared/types'
import * as N from '../services/notesService'
import * as U from '../services/updater'
import * as RF from '../services/redmineFiles'
import * as R from '../services/redmineService'
import * as SR from '../services/slaReportService'
import type { ReportRequest } from '../../shared/slaReport'
import type { PointRequest } from '../../shared/pointReport'
import * as PR from '../services/pointReportService'
import * as SF from '../services/sftpService'
import * as LF from '../services/localFs'
import * as T from '../services/terminalService'
import * as TG from '../services/telegramService'
import type { TelegramInput } from '../../shared/telegram'
import * as V from '../services/vaultService'
import { AppError } from '../services/errors'
import { openExternal } from '../services/external'
import { openFmWindow, validateFmTarget } from '../main/windows'
import { getView, saveSettings } from '../services/settings'
import { loadDataset, runSync, testConnection } from '../services/sync'

const DEV_URL = process.env['ELECTRON_RENDERER_URL']
const MAX_CLIPBOARD = 10_000
const MAX_CLIPBOARD_RICH = 1024 * 1024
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

export function registerIpc(onRedmineApplied: (s: RedmineSettings) => void, beforeUpdateInstall: () => void): void {
  V.startVaultTimers()
  SF.manager.startIdleTimer()
  handle('settings:get', () => getView())
  handle('settings:save', (_e, input: SettingsInput) => saveSettings(input))
  handle('settings:test', (_e, input: SettingsInput) => testConnection(input))
  handle('sync:run', () => runSync())
  handle('dataset:get', () => loadDataset())

  handle('shell:openExternal', async (_e, url: string) => {
    await openExternal(String(url))
    return true as const
  })

  handle('clipboard:write', async (_e, text: string) => {
    if (typeof text !== 'string' || text.length > MAX_CLIPBOARD) throw new AppError('INVALID', 'Teks tidak valid.')
    await clipboard.writeText(text)
    return true as const
  })

  handle('clipboard:writeRich', async (_e, text: string, html?: string) => {
    if (typeof text !== 'string' || text.length > MAX_CLIPBOARD_RICH) throw new AppError('INVALID', 'Teks terlalu panjang untuk disalin.')
    if (html !== undefined && (typeof html !== 'string' || html.length > MAX_CLIPBOARD_RICH))
      throw new AppError('INVALID', 'HTML terlalu panjang untuk disalin.')
    // Satu item berisi teks biasa + HTML: aplikasi yang mendukung format kaya (Word, Outlook) memakai HTML-nya.
    if (html) await clipboard.write([new ClipboardItem({ 'text/plain': text, 'text/html': html })])
    else await clipboard.writeText(text)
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

  // ---- SFTP (memakai vault, jadi dihitung sebagai aktivitas; polling events tidak) ----
  const win = (e: IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender)
  handle('fm:open', (_e, target: unknown) => (openFmWindow(validateFmTarget(target)), true as const))
  // Sesi SFTP ikut ditutup bila jendelanya ditutup (renderer tidak sempat memutus sendiri).
  handle('sftp:connect', async (e, req: SftpConnectReq) => {
    V.touch()
    const s = await SF.connect(req)
    e.sender.once('destroyed', () => SF.manager.disconnect(s.sid))
    return s
  })
  handle('sftp:disconnect', (_e, sid: string) => (SF.manager.disconnect(String(sid)), true as const))
  handle('sftp:list', (_e, sid: string, path: string) => (V.touch(), SF.manager.list(sid, path)))
  handle('sftp:mkdir', async (_e, sid: string, path: string) => (V.touch(), await SF.manager.mkdir(sid, path), true as const))
  handle('sftp:touch', async (_e, sid: string, path: string) => (V.touch(), await SF.manager.touch(sid, path), true as const))
  handle('sftp:rename', async (_e, sid: string, a: string, b: string) => (V.touch(), await SF.manager.rename(sid, a, b), true as const))
  handle('sftp:remove', async (_e, sid: string, paths: string[]) => (V.touch(), await SF.manager.remove(sid, paths), true as const))
  handle(
    'sftp:chown',
    async (_e, sid: string, path: string, owner: string, group: string) => (V.touch(), await SF.manager.chown(sid, path, owner, group), true as const)
  )
  handle('sftp:copy', (_e, sid: string, paths: string[], dest: string) => (V.touch(), SF.manager.copyTo(sid, paths, dest)))
  handle('sftp:chmod', async (_e, sid: string, path: string, mode: string) => (V.touch(), await SF.manager.chmod(sid, path, mode), true as const))
  handle('sftp:download', (e, sid: string, remote: string) => (V.touch(), SF.download(win(e), sid, remote)))
  handle('sftp:upload', (e, sid: string, dir: string, paths?: string[]) => (V.touch(), SF.upload(win(e), sid, dir, paths)))
  handle('sftp:downloadTo', (_e, sid: string, remotes: string[], localDir: string) => (V.touch(), SF.manager.downloadTo(sid, remotes, localDir)))

  // Panel lokal file manager.
  handle('local:list', (_e, path?: string) => LF.list(path))
  handle('local:drives', () => ({ drives: LF.drives(), home: LF.home() }))
  handle('local:mkdir', async (_e, path: string) => (await LF.mkdir(path), true as const))
  handle('local:rename', async (_e, from: string, name: string) => (await LF.rename(from, name), true as const))
  handle('local:copy', (_e, paths: string[], dest: string) => LF.copy(paths, dest))
  handle('local:move', (_e, paths: string[], dest: string) => LF.move(paths, dest))
  handle('local:trash', async (_e, paths: string[]) => (await LF.trash(paths, (p) => shell.trashItem(p)), true as const))
  handle('local:open', async (_e, path: string) => (await LF.open(path, (p) => shell.openPath(p)), true as const))
  handle('sftp:edit', async (_e, sid: string, path: string) => (V.touch(), await SF.manager.edit(sid, path), true as const))
  handle('sftp:events', (_e, sid: string) => SF.manager.events(sid))
  handle('sftp:transfers', (_e, sid: string) => SF.manager.transfers(sid))
  handle('sftp:clearTransfers', (_e, sid: string) => (SF.manager.clearTransfers(sid), true as const))

  // ---- Redmine ----
  handle('redmine:settings:get', () => R.getView())
  handle('redmine:settings:save', (_e, input: RedmineSettingsInput) => R.saveSettings(input, onRedmineApplied))
  handle('redmine:settings:test', (_e, input: RedmineSettingsInput) => R.testConnection(input))
  handle('redmine:state', () => R.getState())
  handle('redmine:snapshot', () => R.loadSnapshot())
  handle('redmine:refresh', () => R.refresh())
  handle('redmine:issue', (_e, id: number) => R.issueDetail(Number(id)))
  handle('redmine:trackers', (_e, ids: number[]) => R.issueTrackers(Array.isArray(ids) ? ids.map(Number) : []))
  handle('redmine:attachment:preview', (_e, id: number) => RF.preview(Number(id)))
  handle('redmine:attachment:open', async (_e, id: number) => (await RF.open(Number(id)), true as const))
  handle('redmine:attachment:save', (e, id: number) => RF.save(BrowserWindow.fromWebContents(e.sender), Number(id)))
  handle('redmine:meta', (_e, projectId: number) => R.issueMeta(Number(projectId)))
  handle('redmine:teams', () => R.teams())
  handle('redmine:teamMembers', (_e, id: number) => R.teamMembers(Number(id)))
  handle('redmine:update', (_e, id: number, change: RedmineUpdate) => R.updateIssue(Number(id), change))
  handle('redmine:testNotify', () => (R.testNotify(), true as const))
  handle('telegram:get', () => TG.getView())
  handle('telegram:save', (_e, input: TelegramInput) => TG.save(input))
  handle('telegram:test', (_e, input: TelegramInput) => TG.test(input))
  handle('telegram:detectChat', (_e, input: TelegramInput) => TG.detectChat(input))
  handle('redmine:report:generate', (_e, req: ReportRequest) => SR.generate(req))
  handle('redmine:report:cancel', () => (SR.cancel(), true as const))
  handle('redmine:report:export', (e) => SR.exportXlsx(BrowserWindow.fromWebContents(e.sender)))
  handle('redmine:points:generate', (_e, req: PointRequest) => PR.generate(req))
  handle('redmine:points:export', (e) => PR.exportXlsx(BrowserWindow.fromWebContents(e.sender)))

  handle('update:state', () => U.getState())
  handle('update:check', () => U.check(true))
  handle('update:install', () => (U.install(beforeUpdateInstall), true as const))
  handle('update:downloadPortable', async () => (await U.downloadPortable(), true as const))

  handle('notes:list', () => N.list())
  handle('notes:save', (_e, note: unknown) => N.save(note))
  handle('notes:remove', (_e, id: unknown) => N.remove(id))

  handle('terminal:open', (_e, req: SftpConnectReq) => (V.touch(), T.open(req)))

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
