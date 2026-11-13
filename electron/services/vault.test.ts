import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createCipheriv, randomBytes, scryptSync } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError } from './errors'
import { Vault } from './vault'

let dir: string
let file: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vault-test-'))
  file = join(dir, 'vault.enc')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const codeOf = (fn: () => unknown): string | null => {
  try {
    fn()
  } catch (e) {
    return (e as AppError).code
  }
  return null
}

describe('Vault', () => {
  it('create -> lock -> unlock mempertahankan data; file tidak berisi rahasia', () => {
    const v = new Vault(file)
    v.create('master-password')
    v.merge(['10.0.0.1:22'], { username: 'root', password: 'S3cr3t-PW' })
    v.lock()
    expect(v.isUnlocked()).toBe(false)

    const raw = readFileSync(file, 'utf8')
    expect(raw).not.toContain('S3cr3t-PW')
    expect(raw).not.toContain('root')

    const v2 = new Vault(file)
    v2.unlock('master-password')
    expect(v2.get('10.0.0.1:22')).toMatchObject({ username: 'root', password: 'S3cr3t-PW' })
  })

  it('password salah ditolak dan ada jeda percobaan', () => {
    const v = new Vault(file)
    v.create('master-password')
    v.lock()
    expect(codeOf(() => v.unlock('salah-salah'))).toBe('VAULT_AUTH')
    // percobaan langsung berikutnya (walau benar) ditahan sementara
    expect(codeOf(() => v.unlock('master-password'))).toBe('VAULT_AUTH')
    expect(v.isUnlocked()).toBe(false)
  })

  it('operasi saat terkunci -> VAULT_LOCKED', () => {
    const v = new Vault(file)
    v.create('master-password')
    v.lock()
    expect(codeOf(() => v.list())).toBe('VAULT_LOCKED')
    expect(codeOf(() => v.get('x'))).toBe('VAULT_LOCKED')
    expect(codeOf(() => v.merge(['x'], { username: 'a' }))).toBe('VAULT_LOCKED')
  })

  it('merge: kolom kosong mempertahankan nilai lama; list tanpa rahasia', () => {
    const v = new Vault(file)
    v.create('master-password')
    v.merge(['a:22', 'b:22'], { username: 'u1', password: 'p1' })
    v.merge(['a:22'], { passphrase: 'pp' })
    v.merge(['b:22'], { username: 'u2', password: '' })
    expect(v.get('a:22')).toEqual({ username: 'u1', password: 'p1', privateKeyPath: '', passphrase: 'pp' })
    expect(v.get('b:22')).toMatchObject({ username: 'u2', password: 'p1' })
    const list = v.list()
    expect(list).toHaveLength(2)
    expect(JSON.stringify(list)).not.toContain('p1')
    v.deleteMany(['a:22'])
    expect(v.list().map((e) => e.id)).toEqual(['b:22'])
  })

  it('validasi master password dan tidak menimpa vault yang ada', () => {
    const v = new Vault(file)
    expect(codeOf(() => v.create('pendek'))).toBe('INVALID')
    v.create('master-password')
    expect(codeOf(() => new Vault(file).create('master-password-2'))).toBe('INVALID')
  })

  it('changePassword: lama wajib benar, baru berlaku, lama tidak lagi', () => {
    const v = new Vault(file)
    v.create('master-password')
    v.merge(['a:22'], { username: 'u', password: 'p' })
    expect(codeOf(() => v.changePassword('bukan-yang-lama', 'password-baru-1'))).toBe('VAULT_AUTH')
    expect(codeOf(() => v.changePassword('master-password', 'pendek'))).toBe('INVALID')
    v.changePassword('master-password', 'password-baru-1')
    v.lock()
    expect(codeOf(() => new Vault(file).unlock('master-password'))).toBe('VAULT_AUTH')
    const v2 = new Vault(file)
    v2.unlock('password-baru-1')
    expect(v2.get('a:22')?.password).toBe('p')
  })

  it('file rusak -> STORAGE; format v:1 lama tetap terbaca', () => {
    writeFileSync(file, 'bukan json')
    expect(codeOf(() => new Vault(file).unlock('x'))).toBe('STORAGE')

    // Vault buatan dashboard lama (parameter scrypt & AES-GCM yang sama).
    const salt = randomBytes(16)
    const key = scryptSync('master-lama-1', salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 })
    const iv = randomBytes(12)
    const c = createCipheriv('aes-256-gcm', key, iv)
    const ct = Buffer.concat([c.update(JSON.stringify({ '1.2.3.4:22': { username: 'tim', password: 'pw', privateKeyPath: '', passphrase: '' } })), c.final()])
    writeFileSync(file, JSON.stringify({ v: 1, salt: salt.toString('base64'), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') }))
    const v = new Vault(file)
    v.unlock('master-lama-1')
    expect(v.get('1.2.3.4:22')?.username).toBe('tim')
  })
})
