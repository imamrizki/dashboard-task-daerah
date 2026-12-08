// Pengaturan bersama semua jendela aplikasi (utama dan file manager) serta pembuat jendela file manager.
import { app, BrowserWindow, type BrowserWindowConstructorOptions } from 'electron'
import { join } from 'node:path'
import type { FmTarget } from '../../shared/types'
import { AppError } from '../services/errors'
import { isSafeExternal, openExternal } from '../services/external'

const DEV_URL = process.env['ELECTRON_RENDERER_URL']

export function isAppUrl(url: string): boolean {
  return DEV_URL ? url.startsWith(DEV_URL) : url.startsWith('file://')
}

export function baseWindowOptions(): BrowserWindowConstructorOptions {
  return {
    show: false,
    backgroundColor: '#0f172a',
    // Aplikasi terpaket memakai ikon yang tertanam di .exe; ikon berkas hanya untuk mode pengembangan.
    ...(app.isPackaged ? {} : { icon: join(app.getAppPath(), 'resources/icon.ico') }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  }
}

// Halaman lain tidak boleh dibuka di dalam jendela aplikasi; tautan web dibuka di browser sistem.
export function guardNavigation(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternal(url)) void openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (!isAppUrl(url)) {
      e.preventDefault()
      if (isSafeExternal(url)) void openExternal(url)
    }
  })
}

// hash: dipakai renderer untuk memilih tampilan (kosong = dashboard utama).
export function loadRenderer(win: BrowserWindow, hash = ''): void {
  if (DEV_URL) void win.loadURL(hash ? `${DEV_URL}#${hash}` : DEV_URL)
  else void win.loadFile(join(__dirname, '../renderer/index.html'), hash ? { hash } : undefined)
}

const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max

export function validateFmTarget(t: unknown): FmTarget {
  const o = (t ?? {}) as Record<string, unknown>
  if (!str(o.hostId, 300) || !str(o.host, 255) || !str(o.label, 300)) throw new AppError('INVALID', 'Target file manager tidak valid.')
  if (typeof o.port !== 'number' || !Number.isInteger(o.port) || o.port < 1 || o.port > 65535) throw new AppError('INVALID', 'Port tidak valid.')
  return { hostId: o.hostId, host: o.host, port: o.port, label: o.label, forceCreds: o.forceCreds === true }
}

// Setiap file manager jendela sendiri (seperti aplikasi terpisah) agar beberapa server bisa dibuka bersamaan.
// Jendela bergeser sedikit dari jendela file manager terakhir agar tidak menumpuk persis.
let lastFm: BrowserWindow | null = null

export function openFmWindow(target: FmTarget): void {
  const prev = lastFm && !lastFm.isDestroyed() && !lastFm.isMinimized() ? lastFm.getBounds() : null
  const win = new BrowserWindow({
    ...baseWindowOptions(),
    width: 1400,
    height: 860,
    minWidth: 900,
    minHeight: 560,
    ...(prev ? { x: prev.x + 28, y: prev.y + 28 } : {}),
    title: `${target.label} · File manager`
  })
  lastFm = win
  win.on('closed', () => {
    if (lastFm === win) lastFm = null
  })
  win.once('ready-to-show', () => win.show())
  guardNavigation(win)
  loadRenderer(win, `fm=${encodeURIComponent(JSON.stringify(target))}`)
}
