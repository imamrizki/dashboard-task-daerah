import { app, BrowserWindow, Menu, session } from 'electron'
import { join } from 'node:path'
import { registerIpc } from '../ipc'
import { isSafeExternal, openExternal } from '../services/external'
import * as Redmine from '../services/redmineService'
import { manager } from '../services/sftpService'
import * as Updater from '../services/updater'
import { syncTray } from './tray'

const DEV_URL = process.env['ELECTRON_RENDERER_URL']

let mainWindow: BrowserWindow | null = null
// true saat pengguna benar-benar keluar (menu tray/Alt+F4 di luar mode tray); jendela tidak lagi disembunyikan.
let quitting = false
// Dimulai otomatis bersama Windows: tidak menampilkan jendela bila mode tray aktif.
const startHidden = process.argv.includes('--hidden')

function showWindow(): void {
  if (!mainWindow) {
    createWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

// Tray + autostart mengikuti pengaturan Redmine. Portable: path exe asli, bukan folder ekstraksi sementara.
function applyRedmineSettings(settings = Redmine.loadSettings()): void {
  syncTray(Redmine.shouldRunInTray(), {
    show: showWindow,
    refresh: () => void Redmine.refresh().catch(() => {}),
    quit: () => app.quit()
  })
  if (app.isPackaged) {
    app.setLoginItemSettings({
      openAtLogin: settings.autoStart && Redmine.isConfigured(),
      path: process.env['PORTABLE_EXECUTABLE_FILE'] ?? process.execPath,
      args: ['--hidden']
    })
  }
}

function isAppUrl(url: string): boolean {
  return DEV_URL ? url.startsWith(DEV_URL) : url.startsWith('file://')
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: 'Dashboard Akses Daerah',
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
  })
  mainWindow = win
  win.on('closed', () => {
    mainWindow = null
  })
  win.once('ready-to-show', () => {
    if (!(startHidden && Redmine.shouldRunInTray())) win.show()
  })
  // Mode tray: tombol tutup hanya menyembunyikan jendela agar polling dan notifikasi tetap jalan.
  win.on('close', (e) => {
    if (!quitting && Redmine.shouldRunInTray()) {
      e.preventDefault()
      win.hide()
    }
  })

  // Halaman lain tidak boleh dibuka di dalam jendela ini; tautan web dibuka di browser sistem.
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

  if (DEV_URL) void win.loadURL(DEV_URL)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

// Identitas aplikasi di Windows (pengelompokan taskbar, shortcut); harus sama dengan appId di electron-builder.yml.
app.setAppUserModelId('id.web.mba.dashboard-daerah')

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => showWindow())

  void app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
    if (app.isPackaged) Menu.setApplicationMenu(null)
    // Sebelum installer pembaruan dijalankan: jangan sembunyikan jendela ke tray, benar-benar keluar.
    registerIpc(applyRedmineSettings, () => {
      quitting = true
    })
    createWindow()
    applyRedmineSettings()
    Redmine.start({ showWindow })
    Updater.start(showWindow)
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  // Tutup semua sesi SFTP dan hapus berkas temp hasil "edit di VS Code".
  app.on('before-quit', () => {
    quitting = true
    Redmine.stop()
    Updater.stop()
    manager.closeAll()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
