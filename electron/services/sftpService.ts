import { BrowserWindow, dialog } from 'electron'
import { spawn, spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import type { SftpConnectReq, SftpSession, TransferSummary } from '../../shared/types'
import { AppError } from './errors'
import { SftpManager } from './sftp'
import { readPrivateKey, validHost, validPort, validUser } from './ssh'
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
  launchEditor
})

// Kredensial: isian manual menimpa vault; vault wajib terbuka (juga untuk isian manual).
export async function connect(req: SftpConnectReq): Promise<SftpSession> {
  V.requireUnlocked()
  if (!validHost(req?.host) || !Number.isInteger(req.port) || !validPort(req.port)) throw new AppError('INVALID', 'Host/port tidak valid.')
  if (req.hostId !== `${req.host}:${req.port}`) throw new AppError('INVALID', 'ID host tidak sesuai.')

  const saved = V.getCred(req.hostId)
  const username = req.username || saved?.username || ''
  const password = req.password || saved?.password || ''
  const privateKeyPath = req.privateKeyPath || saved?.privateKeyPath || ''
  const passphrase = req.passphrase || saved?.passphrase || ''

  if (!validUser(username)) throw new AppError('NEED_CREDS', 'Username belum diisi / tidak valid.')
  if (!password && !privateKeyPath) throw new AppError('NEED_CREDS', 'Password atau private key belum diisi.')
  const privateKey = privateKeyPath ? readPrivateKey(privateKeyPath) : undefined

  const label = String(req.label || `${username}@${req.host}:${req.port}`).slice(0, 120)
  const session = await manager.connect({ host: req.host, port: req.port, username, password, privateKey, passphrase }, label)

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
