import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startMockSftp, type MockSftp } from '../../test-utils/mockSftp.mjs'
import { AppError } from './errors'
import { buildAskpassCmd, buildLauncher, buildSshArgs, cleanupStaleLaunchers, prepareLaunch } from './terminal'

const sshExe = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe')
const hasSsh = process.platform === 'win32' && existsSync(sshExe)
const askpassJs = join(process.cwd(), 'resources', 'askpass.js')

let tmp: string
let srv: MockSftp
beforeEach(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'term-test-'))
  srv = await startMockSftp({ user: 'tim', pass: 'sandi ber-spasi & "aneh"' })
})
afterEach(async () => {
  await srv.close()
  rmSync(tmp, { recursive: true, force: true })
})

const codeOf = (fn: () => unknown): string | null => {
  try {
    fn()
  } catch (e) {
    return (e as AppError).code
  }
  return null
}

describe('buildSshArgs', () => {
  it('argumen dasar, key, dan target user@host', () => {
    expect(buildSshArgs({ host: '10.0.0.1', port: 2222, username: 'tim' })).toEqual([
      '-p', '2222', '-o', 'ServerAliveInterval=30', '-o', 'StrictHostKeyChecking=accept-new',
      '-o', 'HostKeyAlgorithms=+ssh-rsa,ssh-dss', '-o', 'PubkeyAcceptedAlgorithms=+ssh-rsa', 'tim@10.0.0.1'
    ])
    const withKey = buildSshArgs({ host: '10.0.0.1', port: 22, username: 'tim', keyPath: 'C:\\Users\\Budi Santoso\\.ssh\\id_ed25519' })
    expect(withKey).toContain('-i')
    expect(withKey.at(-1)).toBe('tim@10.0.0.1')
  })

  it('folder awal: -t lalu cd ke folder itu; path tidak aman diabaikan', () => {
    const a = buildSshArgs({ host: '10.0.0.1', port: 22, username: 'tim', cwd: '/DATA/var/www/pdl/PATDA V1' })
    expect(a.slice(-3)).toEqual(['-t', 'tim@10.0.0.1', "cd '/DATA/var/www/pdl/PATDA V1' ; exec $SHELL -l"])
    for (const bad of ["/a'b", '/a;rm -rf', '/a$(x)', '/a`x`', '/a"b', '/a%b', 'relatif', '/']) {
      expect(buildSshArgs({ host: '10.0.0.1', port: 22, username: 'tim', cwd: bad }).at(-1)).toBe('tim@10.0.0.1')
    }
  })

  it('menolak host/port/username/key berbahaya', () => {
    expect(codeOf(() => buildSshArgs({ host: 'a b', port: 22, username: 'tim' }))).toBe('INVALID')
    expect(codeOf(() => buildSshArgs({ host: '10.0.0.1', port: 0, username: 'tim' }))).toBe('INVALID')
    expect(codeOf(() => buildSshArgs({ host: '10.0.0.1', port: 22, username: '' }))).toBe('NEED_CREDS')
    expect(codeOf(() => buildSshArgs({ host: '10.0.0.1', port: 22, username: 'x&calc' }))).toBe('NEED_CREDS')
    for (const bad of ['C:\\k" & calc & "', 'a|b', 'a>b', 'a%PATH%', 'a^b', 'a\nb']) {
      expect(codeOf(() => buildSshArgs({ host: '10.0.0.1', port: 22, username: 'tim', keyPath: bad }))).toBe('INVALID')
    }
  })
})

describe('buildLauncher / buildAskpassCmd', () => {
  it('launcher memuat pipe+token tetapi tidak ada password; menghapus dirinya sendiri', () => {
    const text = buildLauncher({
      sshExe: 'C:\\Windows\\System32\\OpenSSH\\ssh.exe',
      sshArgs: buildSshArgs({ host: '10.0.0.1', port: 22, username: 'tim' }),
      askpass: { cmd: 'C:\\data\\askpass.cmd', pipe: '\\\\.\\pipe\\x', token: 'abc123' }
    })
    expect(text).toContain('set "SSH_ASKPASS=C:\\data\\askpass.cmd"')
    expect(text).toContain('set "SSH_ASKPASS_REQUIRE=force"')
    expect(text).toContain('set "DASH_ASKPASS_TOKEN=abc123"')
    expect(text).toContain('del "%~f0"')
    expect(text).toMatch(/\r\n$/)
  })

  it('tanpa askpass: tidak ada variabel askpass', () => {
    const text = buildLauncher({ sshExe: 'ssh.exe', sshArgs: ['tim@h'] })
    expect(text).not.toContain('ASKPASS')
  })

  it('menolak path berbahaya', () => {
    expect(codeOf(() => buildLauncher({ sshExe: 'C:\\a"&calc', sshArgs: [] }))).toBe('INVALID')
    expect(codeOf(() => buildAskpassCmd('C:\\app%PATH%\\x.exe', 'C:\\a.js'))).toBe('INVALID')
    expect(buildAskpassCmd('C:\\Program Files\\App\\app.exe', 'C:\\r\\askpass.js')).toBe(
      '@echo off\r\nset "ELECTRON_RUN_AS_NODE=1"\r\n"C:\\Program Files\\App\\app.exe" "C:\\r\\askpass.js" %*\r\n'
    )
  })
})

describe('cleanupStaleLaunchers', () => {
  it('menghapus launcher lama saja; berkas baru dan berkas lain tidak disentuh', () => {
    const old = join(tmp, 'ssh-aaaaaaaaaaaa.cmd')
    const fresh = join(tmp, 'ssh-bbbbbbbbbbbb.cmd')
    const other = join(tmp, 'catatan-penting.cmd')
    const edit = join(tmp, 'ssh-bukan-launcher.cmd')
    for (const f of [old, fresh, other, edit]) writeFileSync(f, 'x')
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000)
    utimesSync(old, twoHoursAgo, twoHoursAgo)
    utimesSync(other, twoHoursAgo, twoHoursAgo)
    utimesSync(edit, twoHoursAgo, twoHoursAgo)

    expect(cleanupStaleLaunchers(tmp)).toBe(1)
    expect(existsSync(old)).toBe(false)
    expect(existsSync(fresh)).toBe(true)
    expect(existsSync(other)).toBe(true) // bukan pola launcher
    expect(existsSync(edit)).toBe(true) // bukan pola launcher
  })

  it('folder tidak ada -> 0 tanpa galat; prepareLaunch ikut membersihkan', async () => {
    expect(cleanupStaleLaunchers(join(tmp, 'tidak-ada'))).toBe(0)
    const old = join(tmp, 'ssh-cccccccccccc.cmd')
    writeFileSync(old, 'x')
    const d = new Date(Date.now() - 3 * 60 * 60 * 1000)
    utimesSync(old, d, d)
    const p = await prepareLaunch({ host: '10.0.0.1', port: 22, username: 'tim' }, { tmpDir: tmp, askpassCmd: 'x.cmd', sshExe: 'ssh.exe' })
    expect(existsSync(old)).toBe(false)
    expect(existsSync(p.launcher)).toBe(true) // launcher baru tidak ikut terhapus
  })
})

describe('prepareLaunch', () => {
  it('tanpa password/passphrase: tidak ada server askpass (ssh meminta sendiri di terminal)', async () => {
    const p = await prepareLaunch({ host: '10.0.0.1', port: 22, username: 'tim' }, { tmpDir: tmp, askpassCmd: 'x.cmd', sshExe: 'ssh.exe' })
    expect(p.auto).toBe(false)
    expect(readFileSync(p.launcher, 'utf8')).not.toContain('ASKPASS')
  })

  it('dengan password: berkas launcher tidak pernah memuat password', async () => {
    const secret = 'RAHASIA-JANGAN-BOCOR'
    const p = await prepareLaunch({ host: '10.0.0.1', port: 22, username: 'tim', password: secret, passphrase: secret + '2' }, { tmpDir: tmp, askpassCmd: 'x.cmd', sshExe: 'ssh.exe' })
    expect(p.auto).toBe(true)
    const text = readFileSync(p.launcher, 'utf8')
    expect(text).not.toContain(secret)
    expect(text).toContain('DASH_ASKPASS_PIPE')
    p.closeServer()
  })

  it('argumen tidak valid -> galat sebelum server dibuat (tidak ada berkas tersisa)', async () => {
    await expect(prepareLaunch({ host: 'bad host', port: 22, username: 'tim', password: 'x' }, { tmpDir: tmp, askpassCmd: 'x.cmd', sshExe: 'ssh.exe' })).rejects.toMatchObject({ code: 'INVALID' })
  })
})

// Rantai lengkap dengan ssh.exe Windows asli: launcher -> SSH_ASKPASS -> askpass.cmd -> askpass.js -> pipe -> server.
describe.skipIf(!hasSsh)('login otomatis dengan ssh.exe asli', () => {
  const askpassCmd = () => {
    const file = join(tmp, 'askpass.cmd')
    writeFileSync(file, buildAskpassCmd(process.execPath, askpassJs))
    return file
  }

  const runLauncher = (launcher: string) =>
    new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
      const child = spawn('cmd.exe', ['/c', launcher], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
      let out = ''
      let err = ''
      child.stdout.on('data', (c) => (out += c))
      child.stderr.on('data', (c) => (err += c))
      const t = setTimeout(() => child.kill(), 25_000)
      child.on('close', (code) => {
        clearTimeout(t)
        resolve({ code, out, err })
      })
    })

  // Opsi tes agar ~/.ssh/known_hosts dan ~/.ssh/config milik pengguna tidak tersentuh.
  const isolated = ['-F', 'NUL', '-o', 'UserKnownHostsFile=NUL', '-o', 'BatchMode=no', '-o', 'NumberOfPasswordPrompts=1']

  it('password benar (berisi spasi, & dan ") dikirim otomatis dan perintah jarak jauh berjalan', async () => {
    const p = await prepareLaunch(
      { host: '127.0.0.1', port: srv.port, username: 'tim', password: 'sandi ber-spasi & "aneh"', extraArgs: isolated, remoteCommand: 'hostname' },
      { tmpDir: tmp, askpassCmd: askpassCmd(), sshExe }
    )
    expect(readFileSync(p.launcher, 'utf8')).not.toContain('ber-spasi')
    const r = await runLauncher(p.launcher)
    expect(r.out).toContain('ran:hostname')
    expect(r.code).toBe(0)
    expect(srv.log.logins).toEqual(['tim'])
    expect(existsSync(p.launcher)).toBe(false) // launcher menghapus dirinya sendiri
  }, 40_000)

  it('password salah: ssh ditolak dan password tidak diulang (satu percobaan)', async () => {
    const p = await prepareLaunch(
      { host: '127.0.0.1', port: srv.port, username: 'tim', password: 'salah-total', extraArgs: isolated, remoteCommand: 'hostname' },
      { tmpDir: tmp, askpassCmd: askpassCmd(), sshExe }
    )
    const r = await runLauncher(p.launcher)
    expect(r.out).not.toContain('ran:hostname')
    expect(r.err + r.out).toMatch(/Permission denied/i)
    expect(srv.log.logins).toHaveLength(1)
  }, 40_000)

  it('server askpass sudah tertutup setelah password terpakai', async () => {
    const p = await prepareLaunch(
      { host: '127.0.0.1', port: srv.port, username: 'tim', password: 'sandi ber-spasi & "aneh"', extraArgs: isolated, remoteCommand: 'hostname' },
      { tmpDir: tmp, askpassCmd: askpassCmd(), sshExe }
    )
    const pipe = /DASH_ASKPASS_PIPE=(.+)"/.exec(readFileSync(p.launcher, 'utf8'))![1]
    await runLauncher(p.launcher)
    const { connect } = await import('node:net')
    const reachable = await new Promise<boolean>((resolve) => {
      const s = connect(pipe)
      s.on('connect', () => (s.destroy(), resolve(true)))
      s.on('error', () => resolve(false))
    })
    expect(reachable).toBe(false)
  }, 40_000)
})
