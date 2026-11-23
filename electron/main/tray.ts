import { Menu, Tray, app, nativeImage } from 'electron'
import { join } from 'node:path'

let tray: Tray | null = null

function iconPath(): string {
  // Terpaket: icon.ico disalin ke resources/ (extraResources); pengembangan: langsung dari folder proyek.
  return app.isPackaged ? join(process.resourcesPath, 'icon.ico') : join(app.getAppPath(), 'resources/icon.ico')
}

export interface TrayActions {
  show: () => void
  refresh: () => void
  quit: () => void
}

// Ikon tray hanya ada selama dibutuhkan (Redmine terkonfigurasi dan "jalan di tray" aktif).
export function syncTray(enabled: boolean, actions: TrayActions): void {
  if (!enabled) {
    tray?.destroy()
    tray = null
    return
  }
  if (tray) return
  tray = new Tray(nativeImage.createFromPath(iconPath()))
  tray.setToolTip('Dashboard Akses Daerah')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Buka dashboard', click: actions.show },
      { label: 'Segarkan task Redmine', click: actions.refresh },
      { type: 'separator' },
      { label: 'Keluar', click: actions.quit }
    ])
  )
  tray.on('click', actions.show)
}
