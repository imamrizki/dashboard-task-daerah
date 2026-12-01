// Pemeriksa pembaruan aplikasi. Server generic (folder web) berisi latest.yml + Setup.exe + .blockmap hasil `npm run release`.
// Versi Setup (NSIS): unduh di belakang, lalu pengguna memilih "Mulai ulang & perbarui".
// Versi Portable: tidak bisa memasang sendiri, jadi hanya diberi tautan unduh berkas Portable terbaru.
import { app, BrowserWindow, Notification } from 'electron'
import { autoUpdater, type UpdateInfo } from 'electron-updater'
import type { UpdateState } from '../../shared/types'
import { AppError } from './errors'
import { openExternal } from './external'

// Harus sama dengan publish.url di electron-builder.yml.
export const UPDATE_URL = 'http://10.168.26.7/dashboard-daerah-update/'
const FIRST_CHECK_MS = 15_000
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000

const portable = !!process.env['PORTABLE_EXECUTABLE_FILE']

let state: UpdateState = {
  status: app.isPackaged ? 'idle' : 'disabled',
  current: app.getVersion(),
  latest: null,
  percent: null,
  portable,
  checkedAt: null,
  error: null
}
let timer: ReturnType<typeof setInterval> | undefined
let notifiedFor: string | null = null
let manual = false

function setState(patch: Partial<UpdateState>): void {
  state = { ...state, ...patch }
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('update:state', state)
}

function notify(title: string, body: string, onClick?: () => void): void {
  if (!Notification.isSupported()) return
  const n = new Notification({ title, body })
  if (onClick) n.on('click', onClick)
  n.show()
}

// Pesan galat yang ramah; server tidak terjangkau (di luar jaringan kantor/VPN) bukan masalah besar.
function friendly(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  if (
    /ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|ERR_CONNECTION|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_ADDRESS_UNREACHABLE|ERR_TIMED_OUT/i.test(
      msg
    )
  )
    return 'Server pembaruan tidak terjangkau (perlu jaringan kantor/VPN).'
  if (/404/.test(msg)) return 'Berkas pembaruan belum ada di server.'
  if (/sha512 checksum mismatch/i.test(msg)) return 'Berkas pembaruan rusak atau tidak cocok (checksum berbeda). Unduhan dibatalkan.'
  return msg.split('\n')[0]!.slice(0, 300)
}

export function start(showWindow: () => void): void {
  if (!app.isPackaged) return
  autoUpdater.setFeedURL({ provider: 'generic', url: UPDATE_URL })
  autoUpdater.autoDownload = !portable
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.allowDowngrade = false
  autoUpdater.logger = null

  autoUpdater.on('checking-for-update', () => setState({ status: 'checking', error: null }))
  autoUpdater.on('update-not-available', () => setState({ status: 'none', latest: state.current, checkedAt: new Date().toISOString() }))
  autoUpdater.on('update-available', (info: UpdateInfo) => {
    setState({ status: portable ? 'available' : 'downloading', latest: info.version, percent: portable ? null : 0, checkedAt: new Date().toISOString() })
    if (portable && notifiedFor !== info.version) {
      notifiedFor = info.version
      notify('Pembaruan tersedia', `Versi ${info.version} tersedia. Klik untuk mengunduh versi Portable terbaru.`, () => void downloadPortable())
    }
  })
  autoUpdater.on('download-progress', (p) => setState({ status: 'downloading', percent: Math.round(p.percent) }))
  autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
    setState({ status: 'downloaded', latest: info.version, percent: 100 })
    if (notifiedFor !== info.version) {
      notifiedFor = info.version
      notify('Pembaruan siap dipasang', `Versi ${info.version} sudah diunduh. Buka aplikasi lalu klik "Mulai ulang & perbarui".`, showWindow)
    }
  })
  autoUpdater.on('error', (err) => {
    // Gagal di pemeriksaan otomatis tidak perlu mengganggu: status kembali ke idle, galat tetap terlihat di panel.
    setState({
      status: manual ? 'error' : state.latest && state.status === 'downloading' ? 'error' : 'idle',
      error: friendly(err),
      checkedAt: new Date().toISOString()
    })
  })

  setTimeout(() => void check(false), FIRST_CHECK_MS)
  timer = setInterval(() => void check(false), CHECK_EVERY_MS)
}

export function stop(): void {
  clearInterval(timer)
}

export function getState(): UpdateState {
  return state
}

export async function check(byUser = true): Promise<UpdateState> {
  if (!app.isPackaged) throw new AppError('INVALID', 'Pemeriksaan pembaruan hanya berjalan di aplikasi hasil instalasi.')
  // Sudah diunduh/sedang diunduh: tidak perlu memeriksa ulang.
  if (state.status === 'downloading' || state.status === 'downloaded' || state.status === 'checking') return state
  manual = byUser
  try {
    await autoUpdater.checkForUpdates()
  } catch (err) {
    setState({ status: byUser ? 'error' : 'idle', error: friendly(err), checkedAt: new Date().toISOString() })
  } finally {
    manual = false
  }
  return state
}

// Menutup aplikasi, menjalankan installer versi baru secara senyap, lalu membuka aplikasi lagi.
export function install(beforeQuit: () => void): void {
  if (state.status !== 'downloaded') throw new AppError('INVALID', 'Pembaruan belum selesai diunduh.')
  beforeQuit()
  setImmediate(() => autoUpdater.quitAndInstall(true, true))
}

// Portable: buka tautan unduh berkas Portable versi terbaru di browser.
export async function downloadPortable(): Promise<void> {
  if (!state.latest) throw new AppError('INVALID', 'Belum ada versi baru yang diketahui.')
  await openExternal(`${UPDATE_URL}DashboardAksesDaerah-${state.latest}-Portable.exe`)
}
