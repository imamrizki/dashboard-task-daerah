// Vault kredensial terenkripsi (scrypt + AES-256-GCM) disimpan di satu file lokal.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };

class Vault {
  constructor(file) {
    this.file = file;
    this.key = null;
    this.salt = null;
    this.data = null;
    this.failures = 0;
    this.lockedUntil = 0;
  }

  exists() {
    return fs.existsSync(this.file);
  }

  isUnlocked() {
    return this.data !== null;
  }

  _derive(password, salt) {
    return crypto.scryptSync(password, salt, 32, SCRYPT);
  }

  create(password) {
    if (this.exists()) throw new Error('Vault sudah ada');
    if (!password || password.length < 8) throw new Error('Master password minimal 8 karakter');
    this.salt = crypto.randomBytes(16);
    this.key = this._derive(password, this.salt);
    this.data = {};
    this._save();
  }

  unlock(password) {
    const wait = this.lockedUntil - Date.now();
    if (wait > 0) throw new Error(`Terlalu banyak percobaan, tunggu ${Math.ceil(wait / 1000)} detik`);

    const file = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    const salt = Buffer.from(file.salt, 'base64');
    const key = this._derive(password || '', salt);
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(file.iv, 'base64'));
      decipher.setAuthTag(Buffer.from(file.tag, 'base64'));
      const plain = Buffer.concat([decipher.update(Buffer.from(file.ct, 'base64')), decipher.final()]);
      this.data = JSON.parse(plain.toString('utf8'));
    } catch (e) {
      this.failures++;
      this.lockedUntil = Date.now() + Math.min(30, this.failures * 2) * 1000;
      throw new Error('Master password salah');
    }
    this.failures = 0;
    this.salt = salt;
    this.key = key;
  }

  lock() {
    this.key = null;
    this.data = null;
  }

  _need() {
    if (!this.data) throw new Error('Vault terkunci');
  }

  get(id) {
    this._need();
    return this.data[id] || null;
  }

  set(id, cred) {
    this._need();
    this.data[id] = cred;
    this._save();
  }

  delete(id) {
    this._need();
    delete this.data[id];
    this._save();
  }

  // Operasi massal: satu kali simpan ke disk.
  merge(ids, patch) {
    this._need();
    for (const id of ids) {
      const cur = this.data[id] || {};
      this.data[id] = {
        username: patch.username || cur.username || '',
        password: patch.password || cur.password || '',
        privateKeyPath: patch.privateKeyPath || cur.privateKeyPath || '',
        passphrase: patch.passphrase || cur.passphrase || ''
      };
    }
    this._save();
  }

  deleteMany(ids) {
    this._need();
    for (const id of ids) delete this.data[id];
    this._save();
  }

  list() {
    this._need();
    return Object.entries(this.data).map(([id, c]) => ({
      id,
      username: c.username || '',
      hasPassword: !!c.password,
      privateKeyPath: c.privateKeyPath || '',
      hasPassphrase: !!c.passphrase
    }));
  }

  changePassword(oldPassword, newPassword) {
    this._need();
    if (!newPassword || newPassword.length < 8) throw new Error('Master password baru minimal 8 karakter');
    const file = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    const check = this._derive(oldPassword || '', Buffer.from(file.salt, 'base64'));
    if (!crypto.timingSafeEqual(check, this.key)) throw new Error('Master password lama salah');
    this.salt = crypto.randomBytes(16);
    this.key = this._derive(newPassword, this.salt);
    this._save();
  }

  _save() {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const ct = Buffer.concat([cipher.update(JSON.stringify(this.data), 'utf8'), cipher.final()]);
    const out = {
      v: 1,
      salt: this.salt.toString('base64'),
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      ct: ct.toString('base64')
    };
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(out));
    fs.renameSync(tmp, this.file);
  }
}

module.exports = Vault;
