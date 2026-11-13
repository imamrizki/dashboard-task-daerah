// Backend lokal dashboard: static server + API SFTP + launcher terminal SSH + vault kredensial.
// Hanya mendengarkan 127.0.0.1. Jalankan: node server.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const net = require('net');
const { spawn, spawnSync } = require('child_process');
const { Client } = require('ssh2');
const Vault = require('./lib/vault');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8765;
const HOST = '127.0.0.1';
const TOKEN = crypto.randomBytes(24).toString('hex');
const IDLE_MS = 20 * 60 * 1000;
const MAX_EDIT_BYTES = 100 * 1024 * 1024;
const EDIT_DIR = path.join(os.tmpdir(), 'dashboard-daerah-edit');

const vault = new Vault(path.join(ROOT, 'data', 'vault.enc'));
// Vault terkunci otomatis bila tidak ada aktivitas pengguna selama VAULT_IDLE_MIN menit (default 5).
const VAULT_IDLE_MS = (Number(process.env.VAULT_IDLE_MIN) || 5) * 60 * 1000;
let lastActivity = Date.now();
const touchVault = () => { lastActivity = Date.now(); };
const vaultState = () => ({
  exists: vault.exists(),
  unlocked: vault.isUnlocked(),
  idleMs: VAULT_IDLE_MS,
  msLeft: vault.isUnlocked() ? Math.max(0, VAULT_IDLE_MS - (Date.now() - lastActivity)) : 0
});
// File Manager & Terminal hanya boleh dibuka saat vault terbuka (kredensial manual pun tidak dapat melewatinya).
function requireVault() {
  if (!vault.isUnlocked()) throw new HttpError(401, 'Vault terkunci. Buka kunci vault dengan master password terlebih dahulu.', 'VAULT_LOCKED');
}
const KNOWN_HOSTS_FILE = path.join(ROOT, 'data', 'known_hosts.json');
const askpassTokens = new Map(); // token sekali pakai -> { password, passphrase, expires }
const sessions = new Map(); // sid -> { conn, sftp, label, last }

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

// Hanya file ini yang boleh disajikan; server.js, lib/, vault, dll. tidak pernah keluar.
const STATIC_ALLOW = [/^\/index\.html$/, /^\/manifest\.webmanifest$/, /^\/icons\/[\w.-]+$/, /^\/css\/[\w.-]+$/, /^\/js\/[\w.-]+$/, /^\/data\/list-daerah[\w-]*\.json$/];

class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// ---------- helpers ----------

function loadKnownHosts() {
  try { return JSON.parse(fs.readFileSync(KNOWN_HOSTS_FILE, 'utf8')); } catch (e) { return {}; }
}

function saveKnownHosts(obj) {
  fs.mkdirSync(path.dirname(KNOWN_HOSTS_FILE), { recursive: true });
  fs.writeFileSync(KNOWN_HOSTS_FILE, JSON.stringify(obj, null, 2));
}

function send(res, status, body, headers = {}) {
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { 'Cache-Control': 'no-store', ...headers });
  res.end(payload);
}

function readBody(req, limit = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit) {
        reject(new HttpError(413, 'Body terlalu besar'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const txt = Buffer.concat(chunks).toString('utf8');
        resolve(txt ? JSON.parse(txt) : {});
      } catch (e) {
        reject(new HttpError(400, 'JSON tidak valid'));
      }
    });
    req.on('error', reject);
  });
}

function validHost(h) { return typeof h === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(h); }
function validPort(p) { return Number.isInteger(Number(p)) && Number(p) > 0 && Number(p) < 65536; }
function validUser(u) { return typeof u === 'string' && /^[A-Za-z0-9_][A-Za-z0-9._@-]*$/.test(u); }

function getSession(sid) {
  const s = sessions.get(sid);
  if (!s) throw new HttpError(404, 'Sesi SFTP tidak ditemukan / sudah berakhir', 'NO_SESSION');
  s.last = Date.now();
  return s;
}

function closeSession(sid) {
  const s = sessions.get(sid);
  if (!s) return;
  sessions.delete(sid);
  for (const local of s.edits.keys()) fs.unwatchFile(local);
  fs.rm(path.join(EDIT_DIR, sid), { recursive: true, force: true }, () => {});
  try { s.conn.end(); } catch (e) { /* abaikan */ }
}

// Unggah balik file hasil edit di VS Code ke server (dipanggil saat file lokal berubah).
function syncBack(sid, session, local, remote) {
  const edit = session.edits.get(local);
  if (!edit || edit.busy) { if (edit) edit.again = true; return; }
  edit.busy = true;
  const done = (ok, error) => {
    edit.busy = false;
    session.events.push({ path: remote, ok, error, time: Date.now() });
    if (edit.again) { edit.again = false; syncBack(sid, session, local, remote); }
  };
  const rs = fs.createReadStream(local);
  const ws = session.sftp.createWriteStream(remote);
  rs.on('error', e => done(false, e.message));
  ws.on('error', e => done(false, e.message));
  ws.on('close', () => done(true));
  rs.pipe(ws);
}

setInterval(() => {
  const now = Date.now();
  for (const [sid, s] of sessions) if (now - s.last > IDLE_MS) closeSession(sid);
  for (const [t, e] of askpassTokens) if (e.expires < now) askpassTokens.delete(t);
}, 60 * 1000).unref();

setInterval(() => {
  if (vault.isUnlocked() && Date.now() - lastActivity > VAULT_IDLE_MS) {
    vault.lock();
    console.log('Vault dikunci otomatis (idle).');
  }
}, 10 * 1000).unref();

// ---------- SSH / SFTP ----------

function connectSsh({ host, port, username, password, privateKey, passphrase, trustNew, readyTimeout }) {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    const hostId = `${host}:${port}`;
    const state = { mismatch: false, fingerprint: '' };
    let settled = false;
    const fail = err => { if (!settled) { settled = true; try { conn.end(); } catch (e) {} reject(err); } };

    conn.on('ready', () => { if (!settled) { settled = true; resolve(conn); } });
    conn.on('error', err => {
      if (state.mismatch) {
        return fail(new HttpError(409, `Host key ${hostId} berubah (SHA256 ${state.fingerprint}). Kemungkinan server diganti atau ada penyadapan.`, 'HOSTKEY_CHANGED'));
      }
      if (err.level === 'client-authentication') return fail(new HttpError(502, 'Autentikasi gagal (username/password/key salah)', 'AUTH_FAILED'));
      fail(new HttpError(502, `Koneksi gagal: ${err.message}`, 'CONNECT_FAILED'));
    });
    conn.on('keyboard-interactive', (name, instr, lang, prompts, finish) => finish(prompts.map(() => password || '')));

    conn.connect({
      host,
      port: Number(port),
      username,
      password: password || undefined,
      privateKey: privateKey || undefined,
      passphrase: passphrase || undefined,
      tryKeyboard: !!password,
      readyTimeout: readyTimeout || 15000,
      keepaliveInterval: 15000,
      hostHash: 'sha256',
      hostVerifier: hash => {
        const known = loadKnownHosts();
        state.fingerprint = hash;
        if (!known[hostId] || trustNew) {
          known[hostId] = hash;
          saveKnownHosts(known);
          return true;
        }
        if (known[hostId] === hash) return true;
        state.mismatch = true;
        return false;
      }
    });
  });
}

function openSftp(conn) {
  return new Promise((resolve, reject) => conn.sftp((err, sftp) => (err ? reject(err) : resolve(sftp))));
}

const p = (sftp, fn, ...args) => new Promise((resolve, reject) => sftp[fn](...args, (err, res) => (err ? reject(err) : resolve(res))));

async function rmrf(sftp, target) {
  const st = await p(sftp, 'lstat', target);
  if (st.isDirectory()) {
    for (const e of await p(sftp, 'readdir', target)) {
      if (e.filename === '.' || e.filename === '..') continue;
      await rmrf(sftp, path.posix.join(target, e.filename));
    }
    await p(sftp, 'rmdir', target);
  } else {
    await p(sftp, 'unlink', target);
  }
}

function resolveCreds(body) {
  const saved = vault.isUnlocked() && body.id ? vault.get(body.id) || {} : {};
  const username = body.username || saved.username;
  const password = body.password || saved.password;
  let keyPath = body.privateKeyPath || saved.privateKeyPath;
  const passphrase = body.passphrase || saved.passphrase;
  let privateKey;
  if (keyPath) {
    try { privateKey = fs.readFileSync(keyPath); } catch (e) { throw new HttpError(400, `Private key tidak bisa dibaca: ${keyPath}`); }
  }
  return { username, password, passphrase, privateKey, keyPath };
}

// ---------- API ----------

const api = {
  'GET /api/ping': async () => ({
    ok: true,
    platform: process.platform,
    vault: vaultState()
  }),

  'POST /api/vault/unlock': async body => {
    if (vault.exists()) {
      try { vault.unlock(body.password); } catch (e) { throw new HttpError(401, e.message); }
    } else {
      try { vault.create(body.password); } catch (e) { throw new HttpError(400, e.message); }
    }
    touchVault();
    return { ok: true, vault: vaultState() };
  },

  'POST /api/vault/lock': async () => {
    vault.lock();
    return { ok: true, vault: vaultState() };
  },

  'POST /api/vault/creds': async body => {
    if (!vault.isUnlocked()) return { unlocked: false, has: false };
    const c = vault.get(body.id);
    if (!c) return { unlocked: true, has: false };
    return {
      unlocked: true,
      has: true,
      username: c.username || '',
      hasPassword: !!c.password,
      privateKeyPath: c.privateKeyPath || '',
      hasPassphrase: !!c.passphrase
    };
  },

  'POST /api/vault/delete': async body => {
    if (!vault.isUnlocked()) throw new HttpError(401, 'Vault terkunci', 'VAULT_LOCKED');
    vault.delete(body.id);
    return { ok: true };
  },

  // ----- Manajemen vault (gaya password manager) -----
  'POST /api/vault/list': async () => {
    if (!vault.isUnlocked()) throw new HttpError(401, 'Vault terkunci', 'VAULT_LOCKED');
    return { entries: vault.list() };
  },

  'POST /api/vault/reveal': async body => {
    if (!vault.isUnlocked()) throw new HttpError(401, 'Vault terkunci', 'VAULT_LOCKED');
    const c = vault.get(body.id);
    if (!c) throw new HttpError(404, 'Tidak ada kredensial tersimpan');
    return { username: c.username || '', password: c.password || '', passphrase: c.passphrase || '' };
  },

  // Isi kolom yang tidak kosong saja; kolom kosong mempertahankan nilai lama.
  'POST /api/vault/bulk-set': async body => {
    if (!vault.isUnlocked()) throw new HttpError(401, 'Vault terkunci', 'VAULT_LOCKED');
    const ids = Array.isArray(body.ids) ? body.ids.filter(id => typeof id === 'string' && id) : [];
    if (!ids.length) throw new HttpError(400, 'Tidak ada server yang dipilih');
    if (body.username && !validUser(body.username)) throw new HttpError(400, 'Username tidak valid');
    vault.merge(ids, body);
    return { ok: true, count: ids.length };
  },

  // entries: [{ id, username, password, privateKeyPath, passphrase }] - dipakai impor CSV.
  'POST /api/vault/import': async body => {
    if (!vault.isUnlocked()) throw new HttpError(401, 'Vault terkunci', 'VAULT_LOCKED');
    let count = 0;
    const skipped = [];
    for (const e of Array.isArray(body.entries) ? body.entries : []) {
      if (!e.id || (e.username && !validUser(e.username))) { skipped.push(e.id || '(tanpa host)'); continue; }
      vault.merge([e.id], e);
      count++;
    }
    return { ok: true, count, skipped };
  },

  'POST /api/vault/bulk-delete': async body => {
    if (!vault.isUnlocked()) throw new HttpError(401, 'Vault terkunci', 'VAULT_LOCKED');
    vault.deleteMany(Array.isArray(body.ids) ? body.ids : []);
    return { ok: true };
  },

  'POST /api/vault/change-password': async body => {
    if (!vault.isUnlocked()) throw new HttpError(401, 'Vault terkunci', 'VAULT_LOCKED');
    try { vault.changePassword(body.oldPassword, body.newPassword); } catch (e) { throw new HttpError(400, e.message); }
    return { ok: true };
  },

  // Cek keterjangkauan TCP (tanpa login) agar tidak memicu lockout di server.
  'POST /api/hosts/check': async body => {
    const hosts = (Array.isArray(body.hosts) ? body.hosts : []).slice(0, 500).filter(h => validHost(h.ip) && validPort(h.port));
    const results = {};
    const probe = h => new Promise(resolve => {
      const sock = net.connect({ host: h.ip, port: Number(h.port) });
      const done = ok => { sock.destroy(); resolve(ok); };
      sock.setTimeout(2500);
      sock.once('connect', () => done(true));
      sock.once('timeout', () => done(false));
      sock.once('error', () => done(false));
    });
    let next = 0;
    const worker = async () => {
      while (next < hosts.length) {
        const h = hosts[next++];
        results[h.ip + ':' + h.port] = await probe(h);
      }
    };
    await Promise.all(Array.from({ length: 24 }, worker));
    return { results };
  },

  // Uji login nyata (satu percobaan per host) dengan kredensial tersimpan; tidak membuka SFTP/shell.
  'POST /api/vault/test': async body => {
    if (!vault.isUnlocked()) throw new HttpError(401, 'Vault terkunci', 'VAULT_LOCKED');
    const ids = (Array.isArray(body.ids) ? body.ids : []).slice(0, 16);
    const results = {};
    await Promise.all(ids.map(async id => {
      const m = /^(.+):(\d{1,5})$/.exec(String(id));
      if (!m || !validHost(m[1]) || !validPort(m[2])) { results[id] = { status: 'error', message: 'ID host tidak valid' }; return; }
      const c = vault.get(id);
      if (!c || (!c.password && !c.privateKeyPath)) { results[id] = { status: 'nocred', message: 'Belum ada kredensial' }; return; }
      if (!validUser(c.username)) { results[id] = { status: 'error', message: 'Username belum diisi / tidak valid' }; return; }
      let privateKey;
      if (c.privateKeyPath) {
        try { privateKey = fs.readFileSync(c.privateKeyPath); } catch (e) { results[id] = { status: 'error', message: 'Private key tidak bisa dibaca: ' + c.privateKeyPath }; return; }
      }
      const t0 = Date.now();
      try {
        const conn = await connectSsh({ host: m[1], port: m[2], username: c.username, password: c.password, privateKey, passphrase: c.passphrase, readyTimeout: 8000 });
        conn.end();
        results[id] = { status: 'ok', ms: Date.now() - t0 };
      } catch (e) {
        const status = e.code === 'AUTH_FAILED' ? 'auth' : e.code === 'HOSTKEY_CHANGED' ? 'hostkey' : 'unreachable';
        results[id] = { status, message: e.message };
      }
    }));
    return { results };
  },

  'POST /api/sftp/connect': async body => {
    requireVault();
    if (!validHost(body.host) || !validPort(body.port)) throw new HttpError(400, 'Host/port tidak valid');
    const c = resolveCreds(body);
    if (!validUser(c.username)) throw new HttpError(400, 'Username belum diisi / tidak valid', 'NEED_CREDS');
    if (!c.password && !c.privateKey) throw new HttpError(400, 'Password atau private key belum diisi', 'NEED_CREDS');

    const conn = await connectSsh({ host: body.host, port: body.port, ...c, trustNew: !!body.trustNewHostKey });
    let sftp;
    try { sftp = await openSftp(conn); } catch (e) { conn.end(); throw new HttpError(502, `Subsystem SFTP tidak tersedia: ${e.message}`); }

    if (body.save && body.id) {
      if (!vault.isUnlocked()) {
        conn.end();
        throw new HttpError(401, 'Vault terkunci, buka vault dulu untuk menyimpan kredensial', 'VAULT_LOCKED');
      }
      vault.set(body.id, {
        username: c.username,
        password: c.password || '',
        privateKeyPath: c.keyPath || '',
        passphrase: c.passphrase || ''
      });
    }

    const sid = crypto.randomBytes(16).toString('hex');
    const session = { conn, sftp, label: `${c.username}@${body.host}:${body.port}`, last: Date.now(), edits: new Map(), events: [] };
    conn.on('close', () => sessions.delete(sid));
    sessions.set(sid, session);
    let home = '/';
    try { home = await p(sftp, 'realpath', '.'); } catch (e) { /* pakai / */ }
    return { sid, label: session.label, home };
  },

  'POST /api/sftp/disconnect': async body => {
    closeSession(body.sid);
    return { ok: true };
  },

  'POST /api/sftp/list': async body => {
    const { sftp } = getSession(body.sid);
    const dir = await p(sftp, 'realpath', body.path || '.');
    const list = await p(sftp, 'readdir', dir);
    const entries = [];
    for (const e of list) {
      if (e.filename === '.' || e.filename === '..') continue;
      let isDir = e.attrs.isDirectory();
      const isLink = e.attrs.isSymbolicLink();
      if (isLink) {
        try { isDir = (await p(sftp, 'stat', path.posix.join(dir, e.filename))).isDirectory(); } catch (err) { /* link rusak */ }
      }
      entries.push({
        name: e.filename,
        dir: isDir,
        link: isLink,
        size: e.attrs.size,
        mtime: e.attrs.mtime * 1000,
        mode: (e.attrs.mode & 0o7777).toString(8).padStart(4, '0')
      });
    }
    entries.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) : a.dir ? -1 : 1));
    return { path: dir, entries };
  },

  'POST /api/sftp/mkdir': async body => {
    await p(getSession(body.sid).sftp, 'mkdir', body.path);
    return { ok: true };
  },

  'POST /api/sftp/rename': async body => {
    await p(getSession(body.sid).sftp, 'rename', body.from, body.to);
    return { ok: true };
  },

  'POST /api/sftp/delete': async body => {
    const { sftp } = getSession(body.sid);
    for (const target of body.paths || []) {
      if (!target || target === '/') throw new HttpError(400, 'Path tidak boleh dihapus');
      await rmrf(sftp, target);
    }
    return { ok: true };
  },

  'POST /api/sftp/chmod': async body => {
    if (!/^[0-7]{3,4}$/.test(body.mode || '')) throw new HttpError(400, 'Mode harus oktal, mis. 644');
    await p(getSession(body.sid).sftp, 'chmod', body.path, parseInt(body.mode, 8));
    return { ok: true };
  },

  // Unduh ke folder temp, buka di VS Code, lalu unggah balik otomatis setiap file disimpan.
  'POST /api/sftp/edit-external': async body => {
    const session = getSession(body.sid);
    const { sftp } = session;
    const remote = body.path;
    const st = await p(sftp, 'stat', remote);
    if (st.isDirectory()) throw new HttpError(400, 'Itu folder, bukan file');
    if (st.size > MAX_EDIT_BYTES) throw new HttpError(413, `File ${Math.round(st.size / 1048576)} MB terlalu besar untuk dibuka di editor (maks 100 MB). Gunakan download.`);

    const codeCmd = spawnSync('where.exe', ['code.cmd'], { windowsHide: true });
    if (process.platform !== 'win32' || codeCmd.status !== 0) {
      throw new HttpError(501, 'VS Code tidak ditemukan. Pasang VS Code dan pilih "Add to PATH" agar perintah `code` tersedia.', 'NO_VSCODE');
    }

    const safeName = path.posix.basename(remote).replace(/[^\w.\- ]/g, '_') || 'file';
    const hash = crypto.createHash('sha1').update(remote).digest('hex').slice(0, 10);
    const local = path.join(EDIT_DIR, body.sid, hash, safeName);
    if (/["&|<>^%]/.test(local)) throw new HttpError(500, 'Path folder temp mengandung karakter tidak aman');
    fs.mkdirSync(path.dirname(local), { recursive: true });

    fs.unwatchFile(local);
    await new Promise((resolve, reject) => {
      const rs = sftp.createReadStream(remote);
      const ws = fs.createWriteStream(local);
      rs.on('error', reject);
      ws.on('error', reject);
      ws.on('close', resolve);
      rs.pipe(ws);
    });

    session.edits.set(local, { busy: false, again: false });
    fs.watchFile(local, { interval: 700 }, (cur, prev) => {
      if (cur.mtimeMs !== prev.mtimeMs) syncBack(body.sid, session, local, remote);
    });

    const child = spawn('cmd.exe', ['/c', 'code', '--reuse-window', `"${local}"`], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true });
    child.on('error', () => {});
    child.unref();
    return { ok: true, local };
  },

  'POST /api/sftp/events': async body => {
    const session = getSession(body.sid);
    const events = session.events;
    session.events = [];
    return { events };
  },

  'POST /api/sftp/write': async body => {
    const { sftp } = getSession(body.sid);
    await new Promise((resolve, reject) => {
      const ws = sftp.createWriteStream(body.path);
      ws.on('error', reject);
      ws.on('close', resolve);
      ws.end(Buffer.from(body.content || '', 'utf8'));
    });
    return { ok: true };
  },

  'POST /api/terminal/open': async body => {
    requireVault();
    if (process.platform !== 'win32') throw new HttpError(501, 'Peluncuran terminal saat ini hanya mendukung Windows');
    if (!validHost(body.host) || !validPort(body.port)) throw new HttpError(400, 'Host/port tidak valid');
    const c = resolveCreds(body);
    if (!validUser(c.username)) throw new HttpError(400, 'Username belum diisi / tidak valid', 'NEED_CREDS');

    const sshArgs = ['-p', String(Number(body.port)), '-o', 'ServerAliveInterval=30', '-o', 'StrictHostKeyChecking=accept-new'];
    if (c.keyPath) {
      if (/["&|<>^%]/.test(c.keyPath)) throw new HttpError(400, 'Path private key mengandung karakter tidak diizinkan');
      sshArgs.push('-i', c.keyPath);
    }
    sshArgs.push(`${c.username}@${body.host}`);

    if (body.save && body.id && vault.isUnlocked()) {
      vault.merge([body.id], { username: c.username, password: c.password, privateKeyPath: c.keyPath, passphrase: c.passphrase });
    }

    // Login otomatis: ssh meminta password lewat SSH_ASKPASS -> lib/askpass.js -> server ini (token sekali pakai).
    let auto = false;
    const launcherLines = ['@echo off'];
    if (c.password || c.passphrase) {
      const t = crypto.randomBytes(24).toString('hex');
      askpassTokens.set(t, { password: c.password || '', passphrase: c.passphrase || '', expires: Date.now() + 60 * 1000 });
      launcherLines.push(
        `set "SSH_ASKPASS=${path.join(ROOT, 'lib', 'askpass.cmd')}"`,
        'set "SSH_ASKPASS_REQUIRE=force"',
        `set "DASH_ASKPASS_URL=http://127.0.0.1:${PORT}/api/askpass?t=${t}"`
      );
      auto = true;
    }
    const sysSsh = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe');
    const sshExe = fs.existsSync(sysSsh) ? `"${sysSsh}"` : 'ssh.exe';
    launcherLines.push(
      `${sshExe} ${sshArgs.map(a => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}`,
      'if errorlevel 1 pause',
      '(goto) 2>nul & del "%~f0"'
    );
    fs.mkdirSync(EDIT_DIR, { recursive: true });
    const launcher = path.join(EDIT_DIR, `ssh-${crypto.randomBytes(6).toString('hex')}.cmd`);
    fs.writeFileSync(launcher, launcherLines.join('\r\n') + '\r\n');

    const title = `SSH ${body.label || body.host}`.replace(/[^\w .@:-]/g, '').slice(0, 60);
    const hasWt = spawnSync('where.exe', ['wt.exe'], { windowsHide: true }).status === 0;
    const child = hasWt
      ? spawn('wt.exe', ['new-tab', '--title', title, 'cmd.exe', '/c', launcher], { detached: true, stdio: 'ignore' })
      : spawn('cmd.exe', ['/c', 'start', `"${title}"`, 'cmd.exe', '/c', `"${launcher}"`], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true });
    child.on('error', () => {});
    child.unref();
    return { ok: true, auto, terminal: hasWt ? 'Windows Terminal' : 'cmd' };
  }
};

// ---------- HTTP server ----------

function checkOrigin(req) {
  const hostHeader = req.headers.host || '';
  return hostHeader === `127.0.0.1:${PORT}` || hostHeader === `localhost:${PORT}`;
}

function serveStatic(req, res, pathname) {
  if (pathname === '/') pathname = '/index.html';
  if (!STATIC_ALLOW.some(re => re.test(pathname))) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
  const file = path.join(ROOT, pathname);
  if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file)) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });

  let content = fs.readFileSync(file);
  if (pathname === '/index.html') {
    content = Buffer.from(content.toString('utf8').replace('</head>', `  <meta name="api-token" content="${TOKEN}">\n</head>`));
  }
  send(res, 200, content, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
}

async function handleSpecial(req, res, url) {
  const q = url.searchParams;
  if (req.method === 'GET' && url.pathname === '/api/sftp/download') {
    const { sftp } = getSession(q.get('sid'));
    const remote = q.get('path');
    const st = await p(sftp, 'stat', remote);
    if (st.isDirectory()) throw new HttpError(400, 'Tidak bisa mengunduh folder');
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': st.size,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.posix.basename(remote))}`,
      'Cache-Control': 'no-store'
    });
    const rs = sftp.createReadStream(remote);
    rs.on('error', () => res.destroy());
    rs.pipe(res);
    return true;
  }
  if (req.method === 'PUT' && url.pathname === '/api/sftp/upload') {
    const { sftp } = getSession(q.get('sid'));
    const remote = q.get('path');
    if (!remote) throw new HttpError(400, 'Path tujuan kosong');
    await new Promise((resolve, reject) => {
      const ws = sftp.createWriteStream(remote);
      ws.on('error', reject);
      ws.on('close', resolve);
      req.on('error', reject);
      req.pipe(ws);
    });
    send(res, 200, { ok: true }, { 'Content-Type': 'application/json' });
    return true;
  }
  return false;
}

const server = http.createServer(async (req, res) => {
  try {
    if (!checkOrigin(req)) throw new HttpError(403, 'Host tidak diizinkan');
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (!url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET') throw new HttpError(405, 'Method tidak diizinkan');
      return serveStatic(req, res, decodeURIComponent(url.pathname));
    }

    if (req.method === 'GET' && url.pathname === '/api/askpass') {
      const entry = askpassTokens.get(url.searchParams.get('t'));
      const kind = url.searchParams.get('kind');
      if (!entry || entry.expires < Date.now() || !['password', 'passphrase'].includes(kind) || !entry[kind]) throw new HttpError(404, 'Tidak ada');
      const value = entry[kind];
      entry[kind] = ''; // sekali pakai per jenis; salah password tidak diulang otomatis
      if (!entry.password && !entry.passphrase) askpassTokens.delete(url.searchParams.get('t'));
      return send(res, 200, value, { 'Content-Type': 'text/plain; charset=utf-8' });
    }

    const token = req.headers['x-token'] || url.searchParams.get('t');
    if (token !== TOKEN) throw new HttpError(401, 'Token tidak valid. Muat ulang halaman dari server ini.');

    // Polling latar belakang (ping, events) tidak dihitung sebagai aktivitas agar idle-lock tetap berjalan.
    if (url.pathname !== '/api/ping' && url.pathname !== '/api/sftp/events') touchVault();

    if (await handleSpecial(req, res, url)) return;

    const handler = api[`${req.method} ${url.pathname}`];
    if (!handler) throw new HttpError(404, 'Endpoint tidak ada');
    const body = req.method === 'POST' ? await readBody(req) : {};
    send(res, 200, await handler(body), { 'Content-Type': 'application/json' });
  } catch (err) {
    if (res.headersSent) return res.destroy();
    const status = err.status || 500;
    send(res, status, { error: err.message || 'Kesalahan server', code: err.code || undefined }, { 'Content-Type': 'application/json' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Dashboard berjalan di http://localhost:${PORT}`);
  console.log('Tekan Ctrl+C untuk berhenti.');
});

process.on('SIGINT', () => {
  for (const sid of [...sessions.keys()]) closeSession(sid);
  process.exit(0);
});
