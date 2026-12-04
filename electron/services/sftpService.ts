import { BrowserWindow, dialog, Notification } from 'electron'
import { spawn, spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import type { SftpConnectReq, SftpSession, TransferSummary } from '../../shared/types'
import { AppError } from './errors'
import { SftpManager } from './sftp'
import { resolveCreds } from './credsResolver'
import { readPrivateKey } from './ssh'
import * as V from './vaultService'

function launchEditor(local: string): void {
  const found = process.platform === 'win32' && spawnSync('where.exe', ['code.cmd'], { windowsHide: true }).status === 0
  if (!found) {
    throw new AppError('NO_VSCODE', 'VS Code tidak ditemukan. Pasang VS Code dan pilih "Add to PATH" agar perintah `code` tersedia.')
  }
  // Path sudah divalidasi (tanpa karakter shell) di SftpManager.edit.
  const child = spawn('cmd.exe', ['/c', 'code', '--reuse-window', `"${local}"`], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    windowsVerbatimArguments: true
  })
  child.on('error', () => undefined)
  child.unref()
}

export const manager = new SftpManager({
  known: V.knownHosts,
  editDir: join(tmpdir(), 'dashboard-daerah-edit'),
  launchEditor,
  onBackgroundError: (remote, message) => {
    if (Notification.isSupported()) new Notification({ title: 'Gagal menyimpan ke server', body: `${remote}\n${message}` }).show()
  }
})

// Kredensial: isian manual menimpa vault; vault wajib terbuka (juga untuk isian manual).
export async function connect(req: SftpConnectReq): Promise<SftpSession> {
  const { username, password, privateKeyPath, passphrase } = resolveCreds(req)
  if (!password && !privateKeyPath) throw new AppError('NEED_CREDS', 'Password atau private key belum diisi.')
  const privateKey = privateKeyPath ? readPrivateKey(privateKeyPath) : undefined

  // Label sesi selalu "username@host:port" (UI menampilkannya sebagai "login sebagai <username>"); req.label hanya untuk judul dialog.
  const label = `${username}@${req.host}:${req.port}`
  const title = typeof req.label === 'string' && req.label.trim() ? req.label.trim().slice(0, 120) : `${req.host}:${req.port}`
  const session = await manager.connect({ host: req.host, port: req.port, username, password, privateKey, passphrase }, label, title)

  // Simpan hanya setelah login terbukti berhasil.
  if (req.save) V.saveCred(req.hostId, { username, password, privateKeyPath, passphrase })
  return session
}

const winOf = (win: BrowserWindow | null) => win ?? undefined

export async function download(win: BrowserWindow | null, sid: string, remote: string): Promise<{ saved: boolean; path?: string }> {
  const opts = { title: 'Simpan berkas', defaultPath: basename(String(remote)) || 'berkas' }
  const w = winOf(win)
  const r = w ? await dialog.showSaveDialog(w, opts) : await dialog.showSaveDialog(opts)
  if (r.canceled || !r.filePath) return { saved: false }
  await manager.download(sid, remote, r.filePath)
  return { saved: true, path: r.filePath }
}

export async function upload(win: BrowserWindow | null, sid: string, remoteDir: string, localPaths?: string[]): Promise<TransferSummary> {
  let paths = localPaths
  if (paths === undefined) {
    const opts = { title: 'Pilih berkas untuk diunggah', properties: ['openFile', 'multiSelections'] as ('openFile' | 'multiSelections')[] }
    const w = winOf(win)
    const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts)
    if (r.canceled) return { done: [], failed: [] }
    paths = r.filePaths
  }
  if (!Array.isArray(paths) || paths.length > 500 || paths.some((p) => typeof p !== 'string' || p.includes('\0'))) {
    throw new AppError('INVALID', 'Daftar berkas tidak valid.')
  }
  return manager.upload(sid, remoteDir, paths)
}
