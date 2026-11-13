import { app, BrowserWindow, Menu, session } from 'electron'
import { join } from 'node:path'
import { registerIpc } from '../ipc'
import { isSafeExternal, openExternal } from '../services/external'
import { manager } from '../services/sftpService'

const DEV_URL = process.env['ELECTRON_RENDERER_URL']

let mainWindow: BrowserWindow | null = null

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
  win.once('ready-to-show', () => win.show())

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
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  void app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
    if (app.isPackaged) Menu.setApplicationMenu(null)
    registerIpc()
    createWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  // Tutup semua sesi SFTP dan hapus berkas temp hasil "edit di VS Code".
  app.on('before-quit', () => manager.closeAll())

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
