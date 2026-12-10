import { app, BrowserWindow, Menu, session } from 'electron'
import { registerIpc } from '../ipc'
import * as Redmine from '../services/redmineService'
import { manager } from '../services/sftpService'
import * as Updater from '../services/updater'
import { syncTray } from './tray'
import { baseWindowOptions, guardNavigation, loadRenderer } from './windows'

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

function createWindow(): void {
  const win = new BrowserWindow({
    ...baseWindowOptions(),
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    title: 'Dashboard Akses Daerah'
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

  guardNavigation(win)
  loadRenderer(win)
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
    // Pembersihan saat keluar tidak boleh melempar: error di sini memunculkan dialog dan bisa menggagalkan pembaruan.
    for (const step of [() => Redmine.stop(), () => Updater.stop(), () => manager.closeAll()]) {
      try {
        step()
      } catch (e) {
        console.error('[quit] pembersihan gagal:', e)
      }
    }
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
