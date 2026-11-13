// Vault kredensial terenkripsi (scrypt + AES-256-GCM) dalam satu file lokal.
// Format file v:1 identik dengan vault dashboard lama, jadi vault lama tetap bisa dibuka.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { VaultEntry, VaultPatch } from '../../shared/types'
import { AppError } from './errors'

const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }
const MIN_PASSWORD = 8

interface Cred {
  username: string
  password: string
  privateKeyPath: string
  passphrase: string
}

interface VaultFile {
  v: number
  salt: string
  iv: string
  tag: string
  ct: string
}

export class Vault {
  private key: Buffer | null = null
  private salt: Buffer | null = null
  private data: Record<string, Cred> | null = null
  private failures = 0
  private lockedUntil = 0

  constructor(private readonly file: string) {}

  exists(): boolean {
    return existsSync(this.file)
  }

  isUnlocked(): boolean {
    return this.data !== null
  }

  private derive(password: string, salt: Buffer): Buffer {
    return scryptSync(password, salt, 32, SCRYPT)
  }

  create(password: string): void {
    if (this.exists()) throw new AppError('INVALID', 'Vault sudah ada.')
    if (!password || password.length < MIN_PASSWORD) throw new AppError('INVALID', `Master password minimal ${MIN_PASSWORD} karakter.`)
    this.salt = randomBytes(16)
    this.key = this.derive(password, this.salt)
    this.data = {}
    this.save()
  }

  unlock(password: string): void {
    const wait = this.lockedUntil - Date.now()
    if (wait > 0) throw new AppError('VAULT_AUTH', `Terlalu banyak percobaan, tunggu ${Math.ceil(wait / 1000)} detik.`)

    const file = this.readFile()
    const salt = Buffer.from(file.salt, 'base64')
    const key = this.derive(password || '', salt)
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(file.iv, 'base64'))
      decipher.setAuthTag(Buffer.from(file.tag, 'base64'))
      const plain = Buffer.concat([decipher.update(Buffer.from(file.ct, 'base64')), decipher.final()])
      this.data = JSON.parse(plain.toString('utf8')) as Record<string, Cred>
    } catch {
      this.failures++
      this.lockedUntil = Date.now() + Math.min(30, this.failures * 2) * 1000
      throw new AppError('VAULT_AUTH', 'Master password salah.')
    }
    this.failures = 0
    this.salt = salt
    this.key = key
  }

  lock(): void {
    this.key?.fill(0)
    this.key = null
    this.data = null
  }

  private need(): Record<string, Cred> {
    if (!this.data) throw new AppError('VAULT_LOCKED', 'Vault terkunci.')
    return this.data
  }

  get(id: string): Cred | null {
    return this.need()[id] ?? null
  }

  // Operasi massal dengan satu kali simpan; kolom kosong di patch mempertahankan nilai lama.
  merge(ids: string[], patch: VaultPatch): void {
    const data = this.need()
    for (const id of ids) {
      const cur = data[id]
      data[id] = {
        username: patch.username || cur?.username || '',
        password: patch.password || cur?.password || '',
        privateKeyPath: patch.privateKeyPath || cur?.privateKeyPath || '',
        passphrase: patch.passphrase || cur?.passphrase || ''
      }
    }
    this.save()
  }

  deleteMany(ids: string[]): void {
    const data = this.need()
    for (const id of ids) delete data[id]
    this.save()
  }

  list(): VaultEntry[] {
    return Object.entries(this.need()).map(([id, c]) => ({
      id,
      username: c.username || '',
      hasPassword: !!c.password,
      privateKeyPath: c.privateKeyPath || '',
      hasPassphrase: !!c.passphrase
    }))
  }

  changePassword(oldPassword: string, newPassword: string): void {
    this.need()
    if (!newPassword || newPassword.length < MIN_PASSWORD) {
      throw new AppError('INVALID', `Master password baru minimal ${MIN_PASSWORD} karakter.`)
    }
    const file = this.readFile()
    const check = this.derive(oldPassword || '', Buffer.from(file.salt, 'base64'))
    if (!this.key || !timingSafeEqual(check, this.key)) throw new AppError('VAULT_AUTH', 'Master password lama salah.')
    this.salt = randomBytes(16)
    this.key = this.derive(newPassword, this.salt)
    this.save()
  }

  private readFile(): VaultFile {
    try {
      return JSON.parse(readFileSync(this.file, 'utf8')) as VaultFile
    } catch {
      throw new AppError('STORAGE', 'File vault tidak bisa dibaca atau rusak.')
    }
  }

  private save(): void {
    if (!this.key || !this.salt || !this.data) throw new AppError('VAULT_LOCKED', 'Vault terkunci.')
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', this.key, iv)
    const ct = Buffer.concat([cipher.update(JSON.stringify(this.data), 'utf8'), cipher.final()])
    const out: VaultFile = {
      v: 1,
      salt: this.salt.toString('base64'),
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      ct: ct.toString('base64')
    }
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = this.file + '.tmp'
    writeFileSync(tmp, JSON.stringify(out))
    renameSync(tmp, this.file)
  }
}
