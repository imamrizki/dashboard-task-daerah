import { randomBytes } from 'node:crypto'
import { mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AppError } from './errors'
import { startAskpassServer, type AskpassSecrets, type AskpassServer } from './askpass'
import { validHost, validPort, validUser } from './ssh'

// Karakter yang bermakna khusus di cmd.exe: tidak boleh ada di argumen yang masuk ke berkas .cmd.
export const CMD_UNSAFE = /["&|<>^%\r\n\0]/

export interface SshArgsInput {
  host: string
  port: number
  username: string
  keyPath?: string
  // Hanya untuk tes: opsi/perintah tambahan. Tidak pernah diisi dari input pengguna.
  extraArgs?: string[]
  remoteCommand?: string
  // Folder awal di server (dari file manager). Diabaikan bila memuat karakter di luar daftar aman.
  cwd?: string
}

// Path yang aman dimasukkan ke perintah remote dalam tanda kutip tunggal (tanpa ' dan karakter khusus cmd.exe/shell).
export const SAFE_CWD = /^\/[\w./@+,:= -]{0,500}$/

// Server lama (OpenSSH lama/perangkat) hanya menawarkan host key ssh-rsa/ssh-dss, yang dimatikan secara bawaan di ssh.exe modern
// ("no matching host key type found"). Ditambahkan di belakang algoritma modern, jadi server baru tetap memakai yang kuat.
const LEGACY_SSH_OPTS = ['-o', 'HostKeyAlgorithms=+ssh-rsa,ssh-dss', '-o', 'PubkeyAcceptedAlgorithms=+ssh-rsa']

export function buildSshArgs(i: SshArgsInput): string[] {
  if (!validHost(i.host) || !validPort(i.port)) throw new AppError('INVALID', 'Host/port tidak valid.')
  if (!validUser(i.username)) throw new AppError('NEED_CREDS', 'Username belum diisi / tidak valid.')
  const args = ['-p', String(i.port), '-o', 'ServerAliveInterval=30', '-o', 'StrictHostKeyChecking=accept-new', ...LEGACY_SSH_OPTS, ...(i.extraArgs ?? [])]
  if (i.keyPath) {
    if (CMD_UNSAFE.test(i.keyPath)) throw new AppError('INVALID', 'Path private key mengandung karakter yang tidak diizinkan.')
    args.push('-i', i.keyPath)
  }
  // Mulai di folder tertentu: butuh TTY (-t), lalu shell login pengguna. cd gagal = tetap di home.
  const remote = i.remoteCommand ?? (i.cwd && SAFE_CWD.test(i.cwd) && i.cwd !== '/' ? `cd '${i.cwd}' ; exec $SHELL -l` : undefined)
  if (remote && !i.remoteCommand) args.push('-t')
  args.push(`${i.username}@${i.host}`)
  if (remote) args.push(remote)
  if (args.some((a) => CMD_UNSAFE.test(a))) throw new AppError('INVALID', 'Argumen ssh mengandung karakter yang tidak diizinkan.')
  return args
}

const q = (a: string) => (/\s/.test(a) ? `"${a}"` : a)

export interface LauncherInput {
  sshExe: string
  sshArgs: string[]
  // Bila diisi, ssh meminta password/passphrase lewat helper askpass (login otomatis).
  askpass?: { cmd: string; pipe: string; token: string }
}

// Skrip .cmd sekali pakai. TIDAK memuat password: hanya nama pipe + token sekali-pakai yang kedaluwarsa dalam 60 detik.
export function buildLauncher(i: LauncherInput): string {
  const paths = [i.sshExe, ...(i.askpass ? [i.askpass.cmd, i.askpass.pipe, i.askpass.token] : [])]
  if (paths.some((p) => CMD_UNSAFE.test(p))) throw new AppError('INVALID', 'Path mengandung karakter yang tidak diizinkan.')
  const lines = ['@echo off']
  if (i.askpass) {
    lines.push(
      `set "SSH_ASKPASS=${i.askpass.cmd}"`,
      'set "SSH_ASKPASS_REQUIRE=force"',
      `set "DASH_ASKPASS_PIPE=${i.askpass.pipe}"`,
      `set "DASH_ASKPASS_TOKEN=${i.askpass.token}"`
    )
  }
  lines.push(`"${i.sshExe}" ${i.sshArgs.map(q).join(' ')}`, 'if errorlevel 1 pause', '(goto) 2>nul & del "%~f0"')
  return lines.join('\r\n') + '\r\n'
}

// Launcher menghapus dirinya sendiri hanya bila ssh berakhir sukses; bila jendela ditutup setelah galat, berkasnya tertinggal.
// Isinya hanya nama pipe + token yang sudah mati (tanpa password), tetapi tetap dibersihkan agar tidak menumpuk.
const LAUNCHER_RE = /^ssh-[0-9a-f]{12}\.cmd$/

export function cleanupStaleLaunchers(dir: string, maxAgeMs = 60 * 60 * 1000, now = Date.now()): number {
  let removed = 0
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return 0
  }
  for (const name of names) {
    if (!LAUNCHER_RE.test(name)) continue
    const file = join(dir, name)
    try {
      if (now - statSync(file).mtimeMs > maxAgeMs) {
        unlinkSync(file)
        removed++
      }
    } catch {
      /* berkas dipakai/sudah hilang: lewati */
    }
  }
  return removed
}

export interface PrepareDeps {
  tmpDir: string
  askpassCmd: string
  sshExe: string
  startServer?: (secrets: AskpassSecrets) => Promise<AskpassServer>
}

export interface Prepared {
  launcher: string
  // true bila login otomatis (ada password/passphrase); false bila ssh akan meminta sendiri di terminal.
  auto: boolean
  closeServer: () => void
}

export async function prepareLaunch(input: SshArgsInput & { password?: string; passphrase?: string }, deps: PrepareDeps): Promise<Prepared> {
  const sshArgs = buildSshArgs(input)
  const secrets: AskpassSecrets = { password: input.password || undefined, passphrase: input.passphrase || undefined }
  const auto = !!(secrets.password || secrets.passphrase)

  const server = auto ? await (deps.startServer ?? startAskpassServer)(secrets) : null
  try {
    const text = buildLauncher({
      sshExe: deps.sshExe,
      sshArgs,
      askpass: server ? { cmd: deps.askpassCmd, pipe: server.pipe, token: server.token } : undefined
    })
    mkdirSync(deps.tmpDir, { recursive: true })
    cleanupStaleLaunchers(deps.tmpDir)
    const launcher = join(deps.tmpDir, `ssh-${randomBytes(6).toString('hex')}.cmd`)
    writeFileSync(launcher, text, { mode: 0o600 })
    return { launcher, auto, closeServer: () => server?.close() }
  } catch (e) {
    server?.close()
    throw e
  }
}

// Isi askpass.cmd: menjalankan askpass.js dengan runtime Electron/Node yang sedang berjalan (tanpa Node terpasang).
export function buildAskpassCmd(runtimeExe: string, askpassJs: string): string {
  if ([runtimeExe, askpassJs].some((p) => CMD_UNSAFE.test(p))) throw new AppError('INVALID', 'Path aplikasi mengandung karakter yang tidak didukung.')
  return `@echo off\r\nset "ELECTRON_RUN_AS_NODE=1"\r\n"${runtimeExe}" "${askpassJs}" %*\r\n`
}
