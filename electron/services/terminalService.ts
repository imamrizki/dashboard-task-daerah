import { app } from 'electron'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SftpConnectReq } from '../../shared/types'
import { AppError } from './errors'
import { resolveCreds } from './credsResolver'
import { readPrivateKey } from './ssh'
import { buildAskpassCmd, prepareLaunch } from './terminal'
import { dataFile } from './storage'
import * as V from './vaultService'

const TMP_DIR = join(tmpdir(), 'dashboard-daerah-edit')

function askpassJsPath(): string {
  // Paket: disalin ke resources oleh electron-builder (extraResources); dev: folder resources di proyek.
  const p = app.isPackaged ? join(process.resourcesPath, 'askpass.js') : join(app.getAppPath(), 'resources', 'askpass.js')
  if (!existsSync(p)) throw new AppError('STORAGE', `Helper askpass tidak ditemukan: ${p}`)
  return p
}

// askpass.cmd ditulis ulang tiap peluncuran agar path aplikasi selalu mutakhir (mis. setelah update/pindah folder).
function ensureAskpassCmd(): string {
  const file = dataFile('askpass.cmd')
  writeFileSync(file, buildAskpassCmd(process.execPath, askpassJsPath()))
  return file
}

function findSsh(): string {
  const sys = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe')
  if (existsSync(sys)) return sys
  if (spawnSync('where.exe', ['ssh.exe'], { windowsHide: true }).status === 0) return 'ssh.exe'
  throw new AppError('INVALID', 'ssh.exe tidak ditemukan. Aktifkan "OpenSSH Client" di Fitur Opsional Windows.')
}

export interface OpenResult {
  auto: boolean
  terminal: string
}

// Membuka Windows Terminal (atau cmd) dengan ssh. Login otomatis lewat SSH_ASKPASS: ssh memanggil askpass.cmd,
// yang mengambil password sekali pakai dari proses ini lewat named pipe (60 detik, tanpa disk/env/command line).
// Host key baru diterima otomatis (accept-new); host key yang berubah ditolak oleh ssh.
export async function open(req: SftpConnectReq): Promise<OpenResult> {
  if (process.platform !== 'win32') throw new AppError('INVALID', 'Peluncuran terminal saat ini hanya mendukung Windows.')
  const { username, password, privateKeyPath, passphrase } = resolveCreds(req)
  if (privateKeyPath) readPrivateKey(privateKeyPath) // gagal cepat bila key tidak terbaca

  const prepared = await prepareLaunch(
    { host: req.host, port: req.port, username, keyPath: privateKeyPath || undefined, password, passphrase, cwd: typeof req.cwd === 'string' ? req.cwd : undefined },
    { tmpDir: TMP_DIR, askpassCmd: password || passphrase ? ensureAskpassCmd() : '', sshExe: findSsh() }
  )

  // Simpan hanya bila pengguna memintanya; tanpa verifikasi login (terminal interaktif, tidak ada hasilnya di sini).
  if (req.save) V.saveCred(req.hostId, { username, password, privateKeyPath, passphrase })

  const title = `SSH ${req.label || req.host}`.replace(/[^\w .@:()-]/g, '').slice(0, 60)
  const hasWt = spawnSync('where.exe', ['wt.exe'], { windowsHide: true }).status === 0
  const child = hasWt
    ? spawn('wt.exe', ['new-tab', '--title', title, 'cmd.exe', '/c', prepared.launcher], { detached: true, stdio: 'ignore' })
    : spawn('cmd.exe', ['/c', 'start', `"${title}"`, 'cmd.exe', '/c', `"${prepared.launcher}"`], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true })
  child.on('error', () => prepared.closeServer())
  child.unref()
  return { auto: prepared.auto, terminal: hasWt ? 'Windows Terminal' : 'cmd' }
}
