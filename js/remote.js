/**
 * Fitur remote: dialog kredensial, file manager SFTP, dan peluncur terminal SSH.
 * Membutuhkan backend lokal (node server.js); tanpa itu tombol hanya menampilkan petunjuk.
 */
const Remote = (() => {
  const tokenMeta = document.querySelector('meta[name="api-token"]');
  const TOKEN = tokenMeta ? tokenMeta.content : '';
  const DEFAULT_USER = 'tim_egov';

  let targets = [];
  let backend = null; // null = belum dicek, false = tidak ada, objek = info ping
  let fm = null; // state file manager aktif
  const verified = new Map(); // host -> hasil test login { status: ok|auth|unreachable|hostkey|error|testing, ms, message }

  // ---------- util ----------
  const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const joinPath = (dir, name) => (dir.endsWith('/') ? dir : dir + '/') + name;
  const parentPath = p => (p === '/' ? '/' : p.replace(/\/[^/]+\/?$/, '') || '/');

  function fmtSize(n) {
    if (n < 1024) return n + ' B';
    const u = ['KB', 'MB', 'GB', 'TB'];
    let i = -1;
    do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
    return n.toFixed(n < 10 ? 1 : 0) + ' ' + u[i];
  }

  function fmtDate(ms) {
    const d = new Date(ms);
    const z = x => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`;
  }

  async function api(endpoint, body, method) {
    method = method || (body === undefined ? 'GET' : 'POST');
    let res;
    try {
      res = await fetch(endpoint, {
        method,
        headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' },
        body: method === 'POST' ? JSON.stringify(body || {}) : undefined
      });
    } catch (e) {
      throw Object.assign(new Error('Backend tidak merespons'), { code: 'NO_BACKEND' });
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { code: data.code, status: res.status });
    return data;
  }

  async function checkBackend() {
    if (!/^https?:$/.test(location.protocol) || !TOKEN) {
      backend = false;
      return false;
    }
    try {
      backend = await api('/api/ping');
    } catch (e) {
      backend = false;
    }
    updateVaultButton();
    await refreshStatus();
    return !!backend;
  }

  async function ensureBackend() {
    if (backend === null || backend === false) await checkBackend();
    if (!backend) {
      showToast('Backend belum jalan. Jalankan start.bat (node server.js) lalu buka http://localhost:8765');
      return false;
    }
    return true;
  }

  // ---------- modal dasar ----------
  function modal(html, cls) {
    const overlay = document.createElement('div');
    overlay.className = 'rm-overlay';
    overlay.innerHTML = `<div class="rm-modal ${cls || ''}">${html}</div>`;
    document.body.appendChild(overlay);
    const box = overlay.firstElementChild;
    const close = () => overlay.remove();
    overlay.addEventListener('mousedown', e => { if (e.target === overlay && cls !== 'rm-fm') close(); });
    return { overlay, box, close };
  }

  function ask(message, { input, value, okText } = {}) {
    return new Promise(resolve => {
      const m = modal(`
        <div class="rm-title">${esc(message)}</div>
        ${input ? `<input class="rm-input" id="rmAsk" value="${esc(value || '')}">` : ''}
        <div class="rm-actions">
          <button class="btn" data-r="0">Batal</button>
          <button class="btn rm-primary" data-r="1">${esc(okText || 'OK')}</button>
        </div>`, 'rm-small');
      const inp = m.box.querySelector('#rmAsk');
      const done = ok => { const v = inp ? inp.value : true; m.close(); resolve(ok ? v : null); };
      m.box.querySelector('[data-r="0"]').onclick = () => done(false);
      m.box.querySelector('[data-r="1"]').onclick = () => done(true);
      if (inp) {
        inp.focus();
        inp.select();
        inp.onkeydown = e => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); };
      }
    });
  }

  // ---------- vault ----------
  function updateVaultButton() {
    const btn = document.getElementById('vaultBtn');
    if (!btn) return;
    const v = backend && backend.vault;
    btn.style.display = backend ? '' : 'none';
    btn.querySelector('span').textContent = v && v.unlocked ? '🔓' : '🔐';
    btn.title = v && v.unlocked ? 'Vault terbuka — klik untuk mengelola kredensial' : 'Vault terkunci — klik untuk membuka';
  }

  // Tombol header: buka manajer vault (minta master password dulu jika terkunci).
  async function vaultToggle() {
    if (!(await ensureBackend())) return;
    if (!backend.vault.unlocked && !(await vaultPrompt())) return;
    openVaultManager();
  }

  async function vaultLock() {
    backend = { ...backend, ...(await api('/api/vault/lock', {})) };
    updateVaultButton();
    showToast('Vault dikunci');
    refreshStatus();
  }

  // Parser CSV kecil (mendukung tanda kutip dan pemisah , ; tab).
  function parseCsv(text) {
    const rows = [];
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim() || line.trim().startsWith('#')) continue;
      const sep = line.includes('\t') ? '\t' : line.includes(';') && !line.includes(',') ? ';' : ',';
      const cells = [];
      let cur = '';
      let quoted = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (quoted) {
          if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') quoted = false; else cur += ch;
        } else if (ch === '"') quoted = true;
        else if (ch === sep) { cells.push(cur); cur = ''; } else cur += ch;
      }
      cells.push(cur);
      rows.push(cells.map(c => c.trim()));
    }
    return rows;
  }

  // Semua host unik (ip:port) dari dataset dashboard beserta daerah/produk/jenis servernya.
  function collectHosts() {
    const map = new Map();
    const ds = typeof dataset !== 'undefined' ? dataset : {};
    Object.keys(ds).forEach(prod => ds[prod].forEach(item => {
      if (!item.ssh_ip) return;
      const id = hostId(item);
      if (!map.has(id)) map.set(id, { id, ip: item.ssh_ip, port: item.ssh_port || '22', daerah: new Set(), produk: new Set(), server: new Set() });
      const h = map.get(id);
      h.daerah.add(item.kota_kabupaten);
      h.produk.add(prod);
      if (item.server) h.server.add(item.server);
    }));
    return map;
  }

  async function openVaultManager() {
    let entries;
    try { entries = (await api('/api/vault/list', {})).entries; } catch (e) { showToast(e.message); return; }

    const hosts = collectHosts();
    const saved = new Map(entries.map(e => [e.id, e]));
    const revealed = new Map();
    const selected = new Set();
    const filter = { text: '', server: '', produk: '', status: '' };

    const serverTypes = [...new Set([...hosts.values()].flatMap(h => [...h.server]))].sort();
    const products = [...new Set([...hosts.values()].flatMap(h => [...h.produk]))].sort();

    const m = modal(`
      <div class="rm-fm-head">
        <div>
          <div class="rm-title">🔐 Vault Kredensial</div>
          <div class="rm-sub" id="vmCount"></div>
        </div>
        <div class="rm-head-btns">
          <button class="btn rm-primary" id="vmTest" title="Uji login nyata ke server (satu percobaan per server) dengan kredensial tersimpan">🧪 Test koneksi</button>
          <button class="btn" id="vmImport" title="Format: host[:port],username,password[,path_key]">📥 Impor CSV</button>
          <button class="btn" id="vmChangePw">🔑 Ubah master password</button>
          <button class="btn" id="vmLock">🔒 Kunci</button>
          <button class="btn" id="vmClose">✕ Tutup</button>
          <input type="file" id="vmFile" accept=".csv,.txt" hidden>
        </div>
      </div>
      <div class="rm-fm-bar">
        <input class="rm-input" id="vmSearch" placeholder="Cari IP, daerah, produk, username…">
        <select class="select-filter" id="vmServer"><option value="">Semua jenis server</option>${serverTypes.map(s => `<option>${esc(s)}</option>`).join('')}</select>
        <select class="select-filter" id="vmProduk"><option value="">Semua produk</option>${products.map(s => `<option>${esc(s)}</option>`).join('')}</select>
        <select class="select-filter" id="vmStatus"><option value="">Semua status</option><option value="ada">Sudah tersimpan</option><option value="belum">Belum ada kredensial</option><option value="ok">✔ Login berhasil</option><option value="gagal">✘ Login gagal / bermasalah</option></select>
      </div>
      <div class="rm-bulk">
        <div class="rm-bulk-title"><span id="vmSel">0 dipilih</span> — isi kolom lalu terapkan ke server terpilih (kolom kosong = tidak diubah)</div>
        <div class="rm-bulk-row">
          <input class="rm-input" id="vmUser" placeholder="Username" autocomplete="off">
          <input class="rm-input" id="vmPass" type="password" placeholder="Password" autocomplete="off">
          <input class="rm-input" id="vmKey" placeholder="Path private key (opsional)" autocomplete="off">
          <input class="rm-input" id="vmPhrase" type="password" placeholder="Passphrase key (opsional)" autocomplete="off">
          <button class="btn rm-primary" id="vmApply" disabled>Terapkan</button>
          <button class="btn rm-danger" id="vmDelete" disabled>Hapus kredensial</button>
        </div>
      </div>
      <div class="rm-fm-list" id="vmList"></div>
      <div class="rm-fm-status" id="vmStatusBar"></div>`, 'rm-fm rm-vault');

    const q = s => m.box.querySelector(s);
    const status = (msg, bad) => { const el = q('#vmStatusBar'); el.textContent = msg || ''; el.className = 'rm-fm-status' + (bad ? ' bad' : ''); };

    const allRows = () => {
      const rows = [...hosts.values()].map(h => ({ ...h, entry: saved.get(h.id) || null, known: true }));
      saved.forEach((entry, id) => { if (!hosts.has(id)) rows.push({ id, ip: id, port: '', daerah: new Set(), produk: new Set(), server: new Set(), entry, known: false }); });
      return rows.sort((a, b) => a.ip.localeCompare(b.ip, undefined, { numeric: true }) || String(a.port).localeCompare(String(b.port), undefined, { numeric: true }));
    };

    const visibleRows = () => {
      const t = filter.text.toLowerCase();
      return allRows().filter(r => {
        if (filter.server && !r.server.has(filter.server)) return false;
        if (filter.produk && !r.produk.has(filter.produk)) return false;
        if (filter.status === 'ada' && !r.entry) return false;
        if (filter.status === 'belum' && r.entry) return false;
        const vs = (verified.get(r.id) || {}).status;
        if (filter.status === 'ok' && vs !== 'ok') return false;
        if (filter.status === 'gagal' && (!vs || vs === 'ok' || vs === 'testing')) return false;
        if (t) {
          const hay = [r.id, ...r.daerah, ...r.produk, ...r.server, r.entry ? r.entry.username : ''].join(' ').toLowerCase();
          if (!hay.includes(t)) return false;
        }
        return true;
      });
    };

    const testCell = id => {
      const v = verified.get(id);
      if (!v) return '';
      const tip = esc(v.message || '');
      if (v.status === 'testing') return '<span class="vt">⏳ menguji…</span>';
      if (v.status === 'ok') return `<span class="vt ok" title="Login berhasil (${v.ms} ms)">✔ Berhasil</span>`;
      if (v.status === 'auth') return `<span class="vt bad" title="${tip}">✘ Login gagal</span>`;
      if (v.status === 'hostkey') return `<span class="vt warn" title="${tip}">⚠ Host key berubah</span>`;
      if (v.status === 'unreachable') return `<span class="vt warn" title="${tip}">⚠ Tidak terjangkau</span>`;
      return `<span class="vt warn" title="${tip}">⚠ ${tip || 'Error'}</span>`;
    };

    let testing = false;
    let cancelTest = false;
    async function testConnections() {
      if (testing) { cancelTest = true; status('Menghentikan setelah batch berjalan selesai…'); return; }
      const pool = selected.size ? allRows().filter(r => selected.has(r.id)) : visibleRows();
      const rows = pool.filter(r => r.entry && (r.entry.hasPassword || r.entry.privateKeyPath));
      if (!rows.length) { status('Tidak ada server berkredensial untuk diuji (pilih server atau ubah filter)', true); return; }
      const scope = selected.size ? `${rows.length} server terpilih` : `${rows.length} server yang sedang tampil`;
      const msg = `Uji login ke ${scope}?\nSetiap server dicoba SATU kali dengan kredensial tersimpan (tanpa membuka SFTP/shell). Password yang salah tercatat sebagai satu login gagal di server tersebut.`;
      if (!(await ask(msg, { okText: 'Mulai test' }))) return;

      testing = true;
      cancelTest = false;
      const btn = q('#vmTest');
      btn.textContent = '⏹ Hentikan';
      const counts = { ok: 0, auth: 0, unreachable: 0, hostkey: 0, error: 0 };
      let done = 0;
      for (let i = 0; i < rows.length && !cancelTest; i += 8) {
        const ids = rows.slice(i, i + 8).map(r => r.id);
        ids.forEach(id => verified.set(id, { status: 'testing' }));
        render();
        try {
          const res = (await api('/api/vault/test', { ids })).results;
          ids.forEach(id => {
            const r = res[id] || { status: 'error', message: 'Tidak ada hasil' };
            verified.set(id, r);
            counts[r.status] = (counts[r.status] || 0) + 1;
          });
        } catch (e) {
          ids.forEach(id => { verified.set(id, { status: 'error', message: e.message }); counts.error++; });
        }
        done += ids.length;
        status(`Menguji… ${done}/${rows.length}`);
        render();
      }
      ids_clear(rows);
      testing = false;
      btn.textContent = '🧪 Test koneksi';
      const summary = `Selesai (${done}/${rows.length}): ${counts.ok} berhasil, ${counts.auth} login gagal, ${counts.unreachable} tidak terjangkau` + (counts.hostkey ? `, ${counts.hostkey} host key berubah` : '') + (counts.error ? `, ${counts.error} error` : '');
      status(summary, counts.auth + counts.hostkey + counts.error > 0);
      showToast(summary);
      render();
      refreshStatus();
    }
    // entri yang tidak sempat diuji (dihentikan) tidak boleh tersisa berstatus "menguji"
    function ids_clear(rows) { rows.forEach(r => { const v = verified.get(r.id); if (v && v.status === 'testing') verified.delete(r.id); }); }

    const short = (set, n) => { const a = [...set]; return esc(a.slice(0, n).join(', ')) + (a.length > n ? ` <span class="rm-more">+${a.length - n}</span>` : ''); };

    function render() {
      const rows = visibleRows();
      const total = hosts.size;
      const withCred = [...hosts.keys()].filter(id => saved.has(id)).length;
      q('#vmCount').textContent = `${withCred} dari ${total} server sudah punya kredensial · ${saved.size} entri tersimpan`;
      q('#vmSel').textContent = `${selected.size} dipilih`;
      q('#vmApply').disabled = q('#vmDelete').disabled = selected.size === 0;
      const allChecked = rows.length > 0 && rows.every(r => selected.has(r.id));
      q('#vmList').innerHTML = rows.length ? `
        <table class="rm-table">
          <thead><tr>
            <th style="width:28px"><input type="checkbox" id="vmAll" ${allChecked ? 'checked' : ''} title="Pilih semua yang tampil"></th>
            <th>Host</th><th>Daerah</th><th>Produk</th><th>Server</th><th>Username</th><th>Password</th><th>Hasil test</th><th style="width:100px"></th>
          </tr></thead>
          <tbody>${rows.map(r => `
            <tr class="${selected.has(r.id) ? 'sel' : ''}">
              <td><input type="checkbox" data-sel="${esc(r.id)}" ${selected.has(r.id) ? 'checked' : ''}></td>
              <td><code>${esc(r.id)}</code>${r.known ? '' : ' <span class="rm-more" title="Tidak ada di daftar server saat ini">?</span>'}</td>
              <td class="rm-wrap">${short(r.daerah, 2)}</td>
              <td class="rm-wrap">${short(r.produk, 2)}</td>
              <td>${short(r.server, 2)}</td>
              <td>${r.entry ? esc(r.entry.username) || '<span class="rm-muted">—</span>' : '<span class="rm-muted">belum ada</span>'}</td>
              <td>${!r.entry ? '' : revealed.has(r.id) ? `<code>${esc(revealed.get(r.id))}</code>` : (r.entry.hasPassword ? '••••••••' : r.entry.privateKeyPath ? '<span class="rm-muted">key</span>' : '<span class="rm-muted">—</span>')}</td>
              <td>${testCell(r.id)}</td>
              <td class="rm-row-actions">
                ${r.entry && r.entry.hasPassword ? `<button class="copy-btn" data-act="reveal" data-id="${esc(r.id)}" title="Tampilkan/sembunyikan password">👁</button>` : ''}
                <button class="copy-btn" data-act="edit" data-id="${esc(r.id)}" title="Edit">✏️</button>
                ${r.entry ? `<button class="copy-btn" data-act="del" data-id="${esc(r.id)}" title="Hapus">🗑</button>` : ''}
              </td>
            </tr>`).join('')}
          </tbody>
        </table>` : '<div class="rm-empty">Tidak ada server yang cocok dengan filter.</div>';
    }

    async function refresh() {
      entries = (await api('/api/vault/list', {})).entries;
      saved.clear();
      entries.forEach(e => saved.set(e.id, e));
      revealed.clear();
      render();
    }

    async function run(fn) { try { await fn(); } catch (e) { status(e.message, true); showToast(e.message); } }

    async function editEntry(id) {
      const cur = saved.get(id);
      let secrets = { username: '', password: '', passphrase: '' };
      if (cur) { try { secrets = await api('/api/vault/reveal', { id }); } catch (e) { /* kosong */ } }
      const h = hosts.get(id);
      const ed = modal(`
        <div class="rm-title">✏️ Kredensial ${esc(id)}</div>
        <div class="rm-sub">${h ? esc([...h.daerah].slice(0, 3).join(', ')) : 'Tidak ada di daftar server'}</div>
        <label>Username</label><input class="rm-input" id="edUser" value="${esc(secrets.username || (cur ? '' : DEFAULT_USER))}" autocomplete="off">
        <label>Password</label>
        <div class="rm-inline"><input class="rm-input" id="edPass" type="password" value="${esc(secrets.password)}" autocomplete="off"><button class="btn" id="edShow" type="button">👁</button></div>
        <label>Path private key (opsional)</label><input class="rm-input" id="edKey" value="${esc(cur ? cur.privateKeyPath : '')}" autocomplete="off">
        <label>Passphrase key (opsional)</label><input class="rm-input" id="edPhrase" type="password" value="${esc(secrets.passphrase)}" autocomplete="off">
        <div class="rm-error" id="edErr"></div>
        <div class="rm-actions"><button class="btn" id="edCancel">Batal</button><button class="btn rm-primary" id="edSave">Simpan</button></div>`, 'rm-form');
      const e = s => ed.box.querySelector(s);
      e('#edShow').onclick = () => { const i = e('#edPass'); i.type = i.type === 'password' ? 'text' : 'password'; };
      e('#edCancel').onclick = ed.close;
      const save = async () => {
        try {
          await api('/api/vault/bulk-set', { ids: [id], username: e('#edUser').value.trim(), password: e('#edPass').value, privateKeyPath: e('#edKey').value.trim(), passphrase: e('#edPhrase').value });
          verified.delete(id); // hasil test lama tidak berlaku lagi
          ed.close();
          await refresh();
          showToast('Kredensial disimpan');
        } catch (err) { e('#edErr').textContent = err.message; }
      };
      e('#edSave').onclick = save;
      ed.box.onkeydown = ev => { if (ev.key === 'Enter') save(); };
      e('#edUser').focus();
    }

    async function importCsv(file) {
      const rows = parseCsv(await file.text());
      if (rows.length && /^(host|ip|server)/i.test(rows[0][0])) rows.shift(); // buang header
      const byIp = new Map();
      hosts.forEach(h => { if (!byIp.has(h.ip)) byIp.set(h.ip, []); byIp.get(h.ip).push(h.id); });
      const payload = [];
      let unknown = 0;
      rows.forEach(([host, username, password, keyPath]) => {
        if (!host) return;
        const ids = host.includes(':') ? [host] : byIp.get(host) || [];
        if (!ids.length) { unknown++; if (!host.includes(':')) ids.push(`${host}:22`); }
        ids.forEach(id => payload.push({ id, username: username || '', password: password || '', privateKeyPath: keyPath || '' }));
      });
      if (!payload.length) { status('Tidak ada baris valid di file', true); return; }
      const ok = await ask(`Impor ${rows.length} baris menjadi ${payload.length} entri vault?${unknown ? `\n${unknown} host tidak ada di daftar server (tetap disimpan).` : ''}\nNilai kosong tidak menimpa yang sudah ada.`, { okText: 'Impor' });
      if (!ok) return;
      await run(async () => {
        const r = await api('/api/vault/import', { entries: payload });
        payload.forEach(p => verified.delete(p.id));
        await refresh();
        const msg = `${r.count} entri diimpor` + (r.skipped.length ? `, ${r.skipped.length} dilewati (username tidak valid): ${r.skipped.slice(0, 3).join(', ')}` : '');
        status(msg, r.skipped.length > 0);
        showToast(msg);
      });
    }

    // events
    q('#vmClose').onclick = () => { m.close(); refreshStatus(); };
    q('#vmLock').onclick = async () => { await vaultLock(); m.close(); };
    q('#vmSearch').oninput = e => { filter.text = e.target.value.trim(); render(); };
    q('#vmServer').onchange = e => { filter.server = e.target.value; render(); };
    q('#vmProduk').onchange = e => { filter.produk = e.target.value; render(); };
    q('#vmStatus').onchange = e => { filter.status = e.target.value; render(); };
    q('#vmTest').onclick = testConnections;
    q('#vmImport').onclick = () => q('#vmFile').click();
    q('#vmFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) importCsv(f); };

    q('#vmChangePw').onclick = () => {
      const cp = modal(`
        <div class="rm-title">🔑 Ubah Master Password</div>
        <input class="rm-input" id="cpOld" type="password" placeholder="Master password lama" autocomplete="off">
        <input class="rm-input" id="cpNew" type="password" placeholder="Master password baru (min. 8 karakter)" autocomplete="off">
        <input class="rm-input" id="cpNew2" type="password" placeholder="Ulangi master password baru" autocomplete="off">
        <div class="rm-error" id="cpErr"></div>
        <div class="rm-actions"><button class="btn" id="cpCancel">Batal</button><button class="btn rm-primary" id="cpOk">Ubah</button></div>`, 'rm-small');
      const c = s => cp.box.querySelector(s);
      c('#cpCancel').onclick = cp.close;
      c('#cpOk').onclick = async () => {
        if (c('#cpNew').value !== c('#cpNew2').value) { c('#cpErr').textContent = 'Password baru tidak sama'; return; }
        try {
          await api('/api/vault/change-password', { oldPassword: c('#cpOld').value, newPassword: c('#cpNew').value });
          cp.close();
          showToast('Master password diubah');
        } catch (e) { c('#cpErr').textContent = e.message; }
      };
      c('#cpOld').focus();
    };

    q('#vmApply').onclick = async () => {
      const patch = { username: q('#vmUser').value.trim(), password: q('#vmPass').value, privateKeyPath: q('#vmKey').value.trim(), passphrase: q('#vmPhrase').value };
      if (!patch.username && !patch.password && !patch.privateKeyPath && !patch.passphrase) { status('Isi minimal satu kolom (username/password/key)', true); return; }
      const overwrite = [...selected].filter(id => saved.has(id)).length;
      if (!(await ask(`Terapkan ke ${selected.size} server?${overwrite ? `\n${overwrite} di antaranya sudah punya kredensial dan nilainya akan diganti untuk kolom yang diisi.` : ''}`, { okText: 'Terapkan' }))) return;
      await run(async () => {
        const r = await api('/api/vault/bulk-set', { ids: [...selected], ...patch });
        selected.forEach(id => verified.delete(id));
        ['#vmUser', '#vmPass', '#vmKey', '#vmPhrase'].forEach(s => { q(s).value = ''; });
        await refresh();
        status(`Kredensial diterapkan ke ${r.count} server`);
        showToast(`Tersimpan untuk ${r.count} server`);
      });
    };

    q('#vmDelete').onclick = async () => {
      const ids = [...selected].filter(id => saved.has(id));
      if (!ids.length) { status('Server terpilih belum punya kredensial', true); return; }
      if (!(await ask(`Hapus kredensial tersimpan untuk ${ids.length} server?`, { okText: 'Hapus' }))) return;
      await run(async () => {
        await api('/api/vault/bulk-delete', { ids });
        ids.forEach(id => { selected.delete(id); verified.delete(id); });
        await refresh();
        status(`${ids.length} kredensial dihapus`);
      });
    };

    q('#vmList').addEventListener('click', async ev => {
      const all = ev.target.closest('#vmAll');
      if (all) {
        visibleRows().forEach(r => (all.checked ? selected.add(r.id) : selected.delete(r.id)));
        render();
        return;
      }
      const sel = ev.target.closest('[data-sel]');
      if (sel) {
        sel.checked ? selected.add(sel.dataset.sel) : selected.delete(sel.dataset.sel);
        render();
        return;
      }
      const btn = ev.target.closest('[data-act]');
      if (!btn) return;
      const id = btn.dataset.id;
      if (btn.dataset.act === 'edit') editEntry(id);
      if (btn.dataset.act === 'del') {
        if (await ask(`Hapus kredensial ${id}?`, { okText: 'Hapus' })) await run(async () => { await api('/api/vault/bulk-delete', { ids: [id] }); selected.delete(id); await refresh(); });
      }
      if (btn.dataset.act === 'reveal') {
        if (revealed.has(id)) revealed.delete(id);
        else await run(async () => { revealed.set(id, (await api('/api/vault/reveal', { id })).password); });
        render();
      }
    });

    render();
  }

  // Menampilkan prompt master password; resolve true jika vault terbuka.
  function vaultPrompt() {
    return new Promise(resolve => {
      const creating = !backend.vault.exists;
      const m = modal(`
        <div class="rm-title">${creating ? '🔐 Buat Vault Kredensial' : '🔐 Buka Vault Kredensial'}</div>
        <p class="rm-hint">${creating
          ? 'Belum ada vault. Buat master password (min. 8 karakter). Kredensial server disimpan terenkripsi di data/vault.enc. Password ini tidak bisa dipulihkan.'
          : 'Masukkan master password untuk memakai kredensial yang tersimpan.'}</p>
        <input class="rm-input" type="password" id="vPw" placeholder="Master password" autocomplete="off">
        ${creating ? '<input class="rm-input" type="password" id="vPw2" placeholder="Ulangi master password" autocomplete="off">' : ''}
        <div class="rm-error" id="vErr"></div>
        <div class="rm-actions">
          <button class="btn" id="vCancel">Batal</button>
          <button class="btn rm-primary" id="vOk">${creating ? 'Buat' : 'Buka'}</button>
        </div>`, 'rm-small');
      const q = s => m.box.querySelector(s);
      const submit = async () => {
        const pw = q('#vPw').value;
        if (creating && pw !== q('#vPw2').value) { q('#vErr').textContent = 'Password tidak sama'; return; }
        try {
          const r = await api('/api/vault/unlock', { password: pw });
          backend = { ...backend, vault: r.vault };
          updateVaultButton();
          m.close();
          resolve(true);
          refreshStatus();
        } catch (e) {
          q('#vErr').textContent = e.message;
        }
      };
      q('#vOk').onclick = submit;
      q('#vCancel').onclick = () => { m.close(); resolve(false); };
      m.box.onkeydown = e => { if (e.key === 'Enter') submit(); };
      q('#vPw').focus();
    });
  }

  // ---------- dialog kredensial ----------
  // Kredensial disimpan per host (ip:port): satu login berlaku untuk semua produk/daerah di server yang sama.
  const hostId = item => `${item.ssh_ip}:${item.ssh_port || 22}`;
  const targetId = t => hostId(t.item);

  // Klik tombol 📁 / ⌨️: jika kredensial tersimpan di vault, langsung konek tanpa dialog (Shift+klik = paksa dialog).
  async function openTarget(t, mode, ev) {
    if (!(await ensureBackend())) return;
    if (!t || !t.item.ssh_ip) { showToast('Server ini tidak punya IP SSH'); return; }
    const force = !!(ev && ev.shiftKey);
    // Keamanan: File & Terminal hanya bisa dibuka setelah vault dibuka (dipaksa juga oleh server).
    if (!backend.vault.unlocked && !(await vaultPrompt())) {
      showToast('Buka kunci vault dulu untuk membuka File / Terminal');
      return;
    }
    if (!force) {
      let saved = null;
      try { saved = await api('/api/vault/creds', { id: targetId(t) }); } catch (e) { /* lanjut ke dialog */ }
      if (saved && saved.has && (saved.hasPassword || saved.privateKeyPath)) return quickConnect(t, mode);
    }
    connectDialog(t, mode);
  }

  async function quickConnect(t, mode, trustNewHostKey) {
    const body = { id: targetId(t), host: t.item.ssh_ip, port: t.item.ssh_port || '22', label: t.item.kota_kabupaten, trustNewHostKey: !!trustNewHostKey };
    showToast(`Menghubungkan ke ${t.item.kota_kabupaten} (${body.host})…`);
    try {
      if (mode === 'sftp') {
        openFileManager(await api('/api/sftp/connect', body), t);
      } else {
        const r = await api('/api/terminal/open', body);
        showToast(`Terminal ${r.terminal} dibuka` + (r.auto ? ' — login otomatis' : ''));
      }
    } catch (e) {
      if (e.code === 'VAULT_LOCKED') { // terkunci otomatis (idle) di tengah jalan
        syncVaultLocked();
        if (await vaultPrompt()) quickConnect(t, mode, trustNewHostKey);
        return;
      }
      if (e.code === 'HOSTKEY_CHANGED') {
        if (await ask(`${e.message}\n\nTetap percayai host key baru dan lanjutkan?`, { okText: 'Percayai & lanjut' })) quickConnect(t, mode, true);
      } else {
        connectDialog(t, mode, e.message);
      }
    }
  }

  async function connectDialog(t, mode, initialError) {
    if (!(await ensureBackend())) return;
    if (!t || !t.item.ssh_ip) { showToast('Server ini tidak punya IP SSH'); return; }
    const id = targetId(t);
    const host = t.item.ssh_ip;
    const port = t.item.ssh_port || '22';

    let saved = { has: false };
    if (backend.vault.unlocked) {
      try { saved = await api('/api/vault/creds', { id }); } catch (e) { /* abaikan */ }
    }

    const m = modal(`
      <div class="rm-title">${mode === 'sftp' ? '📁 File Manager SFTP' : '⌨️ Terminal SSH'}</div>
      <div class="rm-sub">${esc(t.item.kota_kabupaten)} · ${esc(t.prod)} · <code>${esc(host)}:${esc(port)}</code></div>
      ${saved.has ? '<div class="rm-note ok">✔ Kredensial tersimpan di vault — kosongkan kolom untuk memakainya.</div>' : ''}
      ${!backend.vault.unlocked ? '<div class="rm-note warn">🔐 Vault terkunci. <a href="#" id="rmUnlock">Buka vault</a> untuk memakai / menyimpan kredensial.</div>' : ''}
      <label>Username</label>
      <input class="rm-input" id="rmUser" value="${esc(saved.username || DEFAULT_USER)}" autocomplete="off">
      <label>Password</label>
      <input class="rm-input" id="rmPass" type="password" placeholder="${saved.hasPassword ? '•••••••• (tersimpan)' : ''}" autocomplete="off">
      <label>Private key (path file, opsional)</label>
      <input class="rm-input" id="rmKey" value="${esc(saved.privateKeyPath || '')}" placeholder="C:\\Users\\nama\\.ssh\\id_ed25519" autocomplete="off">
      <label>Passphrase key (opsional)</label>
      <input class="rm-input" id="rmPhrase" type="password" placeholder="${saved.hasPassphrase ? '•••••••• (tersimpan)' : ''}" autocomplete="off">
      <label class="rm-check"><input type="checkbox" id="rmSave" ${backend.vault.unlocked ? 'checked' : 'disabled'}> Simpan kredensial di vault</label>
      <div class="rm-error" id="rmErr">${esc(initialError || '')}</div>
      <div class="rm-actions">
        ${saved.has ? '<button class="btn rm-danger" id="rmForget">Hapus tersimpan</button>' : ''}
        <button class="btn" id="rmCancel">Batal</button>
        <button class="btn rm-primary" id="rmGo">${mode === 'sftp' ? 'Hubungkan' : 'Buka Terminal'}</button>
      </div>`, 'rm-form');

    const q = s => m.box.querySelector(s);
    const err = msg => { q('#rmErr').textContent = msg || ''; };

    const unlock = q('#rmUnlock');
    if (unlock) unlock.onclick = async e => {
      e.preventDefault();
      if (await vaultPrompt()) { m.close(); connectDialog(t, mode); }
    };
    if (q('#rmForget')) q('#rmForget').onclick = async () => {
      await api('/api/vault/delete', { id });
      m.close();
      refreshStatus();
      showToast('Kredensial tersimpan dihapus');
    };
    q('#rmCancel').onclick = m.close;

    const go = async (trustNewHostKey) => {
      err('');
      const body = {
        id, host, port,
        username: q('#rmUser').value.trim(),
        password: q('#rmPass').value,
        privateKeyPath: q('#rmKey').value.trim(),
        passphrase: q('#rmPhrase').value,
        save: q('#rmSave').checked,
        trustNewHostKey: !!trustNewHostKey
      };
      const btn = q('#rmGo');
      btn.disabled = true;
      btn.textContent = 'Menghubungkan…';
      try {
        if (mode === 'sftp') {
          const r = await api('/api/sftp/connect', body);
          m.close();
          if (body.save) refreshStatus();
          openFileManager(r, t);
        } else {
          const r = await api('/api/terminal/open', { ...body, label: t.item.kota_kabupaten });
          m.close();
          if (body.save) refreshStatus();
          showToast(`Terminal ${r.terminal} dibuka` + (r.auto ? ' — login otomatis' : ' — masukkan password di terminal'));
        }
      } catch (e) {
        btn.disabled = false;
        btn.textContent = mode === 'sftp' ? 'Hubungkan' : 'Buka Terminal';
        if (e.code === 'VAULT_LOCKED') {
          syncVaultLocked();
          if (await vaultPrompt()) go(trustNewHostKey);
        } else if (e.code === 'HOSTKEY_CHANGED') {
          if (await ask(`${e.message}\n\nTetap percayai host key baru dan lanjutkan?`, { okText: 'Percayai & lanjut' })) go(true);
        } else {
          err(e.message);
        }
      }
    };
    q('#rmGo').onclick = () => go(false);
    m.box.onkeydown = e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') go(false); };
    q('#rmPass').focus();
  }

  // ---------- file manager ----------
  function openFileManager(conn, target) {
    const m = modal(`
      <div class="rm-fm-head">
        <div>
          <div class="rm-title">📁 ${esc(conn.label)}</div>
          <div class="rm-sub">${esc(target.item.kota_kabupaten)} · ${esc(target.prod)}</div>
        </div>
        <button class="btn" id="fmClose">✕ Tutup</button>
      </div>
      <div class="rm-fm-bar">
        <button class="btn" id="fmUp" title="Folder induk">⬆</button>
        <button class="btn" id="fmRefresh" title="Muat ulang">⟳</button>
        <input class="rm-input" id="fmPath">
        <button class="btn" id="fmMkdir">📂 Folder Baru</button>
        <button class="btn" id="fmNewFile">📄 File Baru</button>
        <button class="btn" id="fmUpload">⬆ Upload</button>
        <button class="btn rm-danger" id="fmDelSel" disabled>🗑 Hapus</button>
        <input type="file" id="fmFile" multiple hidden>
      </div>
      <div class="rm-fm-list" id="fmList"><div class="rm-empty">Memuat…</div></div>
      <div class="rm-fm-status" id="fmStatus"></div>`, 'rm-fm');

    const q = s => m.box.querySelector(s);
    fm = { sid: conn.sid, path: conn.home, entries: [], selected: new Set(), m };

    const status = (msg, bad) => { const el = q('#fmStatus'); el.textContent = msg || ''; el.className = 'rm-fm-status' + (bad ? ' bad' : ''); };
    const run = async (fn) => { try { return await fn(); } catch (e) { status(e.message, true); showToast(e.message); if (e.code === 'NO_SESSION') q('#fmList').innerHTML = '<div class="rm-empty">Sesi berakhir. Tutup dan hubungkan ulang.</div>'; } };

    async function load(p) {
      await run(async () => {
        status('Memuat…');
        const r = await api('/api/sftp/list', { sid: fm.sid, path: p });
        fm.path = r.path;
        fm.entries = r.entries;
        fm.selected.clear();
        q('#fmPath').value = r.path;
        render();
        status(`${r.entries.length} item`);
      });
    }

    function render() {
      const list = q('#fmList');
      q('#fmDelSel').disabled = fm.selected.size === 0;
      if (!fm.entries.length) { list.innerHTML = '<div class="rm-empty">Folder kosong. Seret file ke sini untuk upload.</div>'; return; }
      list.innerHTML = `
        <table class="rm-table">
          <thead><tr><th style="width:28px"></th><th>Nama</th><th style="width:90px">Ukuran</th><th style="width:140px">Diubah</th><th style="width:60px">Mode</th><th style="width:170px"></th></tr></thead>
          <tbody>
          ${fm.entries.map((e, i) => `
            <tr data-i="${i}" class="${fm.selected.has(i) ? 'sel' : ''}">
              <td><input type="checkbox" data-sel="${i}" ${fm.selected.has(i) ? 'checked' : ''}></td>
              <td class="rm-name ${e.dir ? 'dir' : ''}" data-open="${i}">${e.dir ? '📁' : e.link ? '🔗' : '📄'} ${esc(e.name)}</td>
              <td>${e.dir ? '' : fmtSize(e.size)}</td>
              <td>${fmtDate(e.mtime)}</td>
              <td><code>${e.mode}</code></td>
              <td class="rm-row-actions">
                ${e.dir ? '' : `<button class="copy-btn" data-act="dl" data-i="${i}" title="Download">⬇</button>
                <button class="copy-btn" data-act="edit" data-i="${i}" title="Buka di VS Code">✏️</button>`}
                <button class="copy-btn" data-act="ren" data-i="${i}" title="Ganti nama">🏷</button>
                <button class="copy-btn" data-act="chmod" data-i="${i}" title="Ubah mode">🔧</button>
                <button class="copy-btn" data-act="del" data-i="${i}" title="Hapus">🗑</button>
              </td>
            </tr>`).join('')}
          </tbody>
        </table>`;
    }

    async function upload(files) {
      for (const f of files) {
        await run(async () => {
          const dest = joinPath(fm.path, f.name);
          if (fm.entries.some(e => e.name === f.name) && !confirm(`"${f.name}" sudah ada. Timpa?`)) return;
          status(`Mengunggah ${f.name} (${fmtSize(f.size)})…`);
          const res = await fetch(`/api/sftp/upload?sid=${fm.sid}&path=${encodeURIComponent(dest)}`, { method: 'PUT', headers: { 'X-Token': TOKEN }, body: f });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'Upload gagal');
        });
      }
      showToast('Upload selesai');
      load(fm.path);
    }

    function download(e) {
      const a = document.createElement('a');
      a.href = `/api/sftp/download?sid=${fm.sid}&path=${encodeURIComponent(joinPath(fm.path, e.name))}&t=${TOKEN}`;
      a.download = e.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }

    // Buka di VS Code; perubahan yang disimpan diunggah balik otomatis oleh backend.
    async function edit(e) {
      await run(async () => {
        status(`Mengunduh & membuka ${e.name} di VS Code…`);
        await api('/api/sftp/edit-external', { sid: fm.sid, path: joinPath(fm.path, e.name) });
        status(`${e.name} dibuka di VS Code — simpan (Ctrl+S) untuk mengunggah balik otomatis`);
      });
    }

    async function remove(items) {
      const names = items.map(e => e.name);
      const label = names.length === 1 ? `"${names[0]}"` : `${names.length} item`;
      if (!(await ask(`Hapus ${label}? Folder dihapus beserta isinya dan tidak bisa dikembalikan.`, { okText: 'Hapus' }))) return;
      await run(async () => {
        await api('/api/sftp/delete', { sid: fm.sid, paths: names.map(n => joinPath(fm.path, n)) });
        showToast('Dihapus');
        await load(fm.path);
      });
    }

    // events
    q('#fmClose').onclick = async () => {
      try { await api('/api/sftp/disconnect', { sid: fm.sid }); } catch (e) { /* abaikan */ }
      fm = null;
      m.close();
    };
    q('#fmUp').onclick = () => load(parentPath(fm.path));
    q('#fmRefresh').onclick = () => load(fm.path);
    q('#fmPath').onkeydown = e => { if (e.key === 'Enter') load(e.target.value.trim() || '/'); };
    q('#fmUpload').onclick = () => q('#fmFile').click();
    q('#fmFile').onchange = e => { upload([...e.target.files]); e.target.value = ''; };
    q('#fmMkdir').onclick = async () => {
      const name = await ask('Nama folder baru', { input: true });
      if (name) await run(async () => { await api('/api/sftp/mkdir', { sid: fm.sid, path: joinPath(fm.path, name) }); load(fm.path); });
    };
    q('#fmNewFile').onclick = async () => {
      const name = await ask('Nama file baru', { input: true });
      if (name) await run(async () => {
        await api('/api/sftp/write', { sid: fm.sid, path: joinPath(fm.path, name), content: '' });
        await load(fm.path);
        const e = fm.entries.find(x => x.name === name);
        if (e) edit(e);
      });
    };
    q('#fmDelSel').onclick = () => remove([...fm.selected].map(i => fm.entries[i]));

    const list = q('#fmList');
    list.addEventListener('click', async ev => {
      const sel = ev.target.closest('[data-sel]');
      if (sel) {
        const i = Number(sel.dataset.sel);
        sel.checked ? fm.selected.add(i) : fm.selected.delete(i);
        sel.closest('tr').classList.toggle('sel', sel.checked);
        q('#fmDelSel').disabled = fm.selected.size === 0;
        return;
      }
      const open = ev.target.closest('[data-open]');
      if (open) {
        const e = fm.entries[Number(open.dataset.open)];
        if (e.dir) load(joinPath(fm.path, e.name)); else edit(e);
        return;
      }
      const btn = ev.target.closest('[data-act]');
      if (!btn) return;
      const e = fm.entries[Number(btn.dataset.i)];
      if (btn.dataset.act === 'dl') download(e);
      if (btn.dataset.act === 'edit') edit(e);
      if (btn.dataset.act === 'del') remove([e]);
      if (btn.dataset.act === 'ren') {
        const name = await ask(`Ganti nama "${e.name}" menjadi`, { input: true, value: e.name });
        if (name && name !== e.name) await run(async () => { await api('/api/sftp/rename', { sid: fm.sid, from: joinPath(fm.path, e.name), to: joinPath(fm.path, name) }); load(fm.path); });
      }
      if (btn.dataset.act === 'chmod') {
        const mode = await ask(`Mode (oktal) untuk "${e.name}"`, { input: true, value: e.mode.replace(/^0/, '') });
        if (mode) await run(async () => { await api('/api/sftp/chmod', { sid: fm.sid, path: joinPath(fm.path, e.name), mode }); load(fm.path); });
      }
    });

    // drag & drop upload
    ['dragenter', 'dragover'].forEach(n => list.addEventListener(n, e => { e.preventDefault(); list.classList.add('drop'); }));
    ['dragleave', 'drop'].forEach(n => list.addEventListener(n, e => { e.preventDefault(); list.classList.remove('drop'); }));
    list.addEventListener('drop', e => { if (e.dataTransfer.files.length) upload([...e.dataTransfer.files]); });

    const poll = setInterval(async () => {
      if (!fm) return clearInterval(poll);
      try {
        const r = await api('/api/sftp/events', { sid: fm.sid });
        r.events.forEach(ev => {
          const name = ev.path.split('/').pop();
          if (ev.ok) { showToast(`${name} tersimpan ke server`); status(`${name} tersimpan ke server ${new Date().toLocaleTimeString()}`); }
          else { showToast(`Gagal menyimpan ${name}: ${ev.error}`); status(`Gagal menyimpan ${name}: ${ev.error}`, true); }
        });
        if (r.events.some(ev => ev.ok)) load(fm.path);
      } catch (e) { clearInterval(poll); }
    }, 2000);

    load(conn.home);
  }

  // ---------- penanda status di kartu (kredensial tersimpan & keterjangkauan) ----------
  let readyIds = new Set(); // host dengan kredensial usable di vault
  let reach = new Map(); // host -> true/false hasil cek TCP
  let checking = false;

  const isReady = item => !!item.ssh_ip && readyIds.has(hostId(item));
  const isBad = item => !!item.ssh_ip && (verified.get(hostId(item)) || {}).status === 'auth';
  const vaultOpen = () => !!(backend && backend.vault && backend.vault.unlocked);

  function rerender() {
    const sel = document.getElementById('credFilter');
    if (sel) sel.disabled = !vaultOpen();
    if (typeof dataset === 'undefined' || !Object.keys(dataset).length) return; // data belum dimuat
    if (typeof renderContent === 'function') renderContent();
  }

  function updateBar() {
    const bar = document.getElementById('remoteBar');
    if (!bar) return;
    if (!backend) { bar.style.display = 'none'; return; }
    bar.style.display = '';
    if (!vaultOpen()) {
      bar.innerHTML = `<span class="rb-text">🔐 Vault terkunci — buka kunci vault untuk membuka File / Terminal dan melihat server yang siap konek.</span>
        <button class="btn rm-primary" id="rbUnlock">Buka Vault</button>`;
      bar.querySelector('#rbUnlock').onclick = vaultToggle;
      return;
    }
    const all = [...collectHosts().keys()];
    const ready = all.filter(id => readyIds.has(id)).length;
    const up = all.filter(id => reach.get(id) === true).length;
    const down = all.filter(id => reach.get(id) === false).length;
    const badLogin = all.filter(id => (verified.get(id) || {}).status === 'auth').length;
    const okLogin = all.filter(id => (verified.get(id) || {}).status === 'ok').length;
    bar.innerHTML = `
      <span class="rb-chip ok">✔ ${ready - badLogin} siap konek</span>
      ${okLogin ? `<span class="rb-chip ok">🧪 ${okLogin} login terverifikasi</span>` : ''}
      ${badLogin ? `<span class="rb-chip down">✘ ${badLogin} kredensial salah</span>` : ''}
      <span class="rb-chip">${all.length - ready} belum ada kredensial</span>
      ${reach.size ? `<span class="rb-chip up">● ${up} terjangkau</span><span class="rb-chip down">● ${down} tidak terjangkau</span>` : ''}
      <span class="rb-chip" id="rbLock"></span>
      <span class="rb-spacer"></span>
      <button class="btn" id="rbCheck" ${checking ? 'disabled' : ''}>${checking ? '⏳ Memeriksa…' : '📡 Cek koneksi'}</button>
      <button class="btn" id="rbManage">🔐 Kelola vault</button>
      <button class="btn" id="rbLockNow" title="Kunci vault sekarang">🔒 Kunci</button>`;
    bar.querySelector('#rbLockNow').onclick = () => vaultLock();
    updateLockChip();
    bar.querySelector('#rbCheck').onclick = checkReach;
    bar.querySelector('#rbManage').onclick = vaultToggle;
  }

  // Sisa waktu sebelum vault terkunci otomatis (idle).
  function updateLockChip() {
    const chip = document.getElementById('rbLock');
    if (!chip || !vaultOpen()) return;
    const left = backend.vault.msLeft;
    chip.textContent = left < 60000 ? '🔓 terkunci otomatis <1 mnt' : `🔓 terkunci otomatis ${Math.ceil(left / 60000)} mnt lagi`;
    chip.className = 'rb-chip' + (left < 60000 ? ' down' : '');
  }

  // Vault terkunci di sisi server (idle-lock): sinkronkan tampilan & tutup manajer vault yang terbuka.
  function syncVaultLocked() {
    if (!backend) return;
    backend = { ...backend, vault: { ...backend.vault, unlocked: false, msLeft: 0 } };
    const mgr = document.querySelector('.rm-vault');
    if (mgr) mgr.closest('.rm-overlay').remove();
    updateVaultButton();
    refreshStatus();
  }

  // Polling ringan (tidak dihitung sebagai aktivitas): deteksi auto-lock & perbarui hitung mundur.
  setInterval(async () => {
    if (!backend) return;
    try {
      const r = await api('/api/ping');
      const wasOpen = vaultOpen();
      backend = r;
      if (wasOpen && !r.vault.unlocked) {
        syncVaultLocked();
        showToast('🔒 Vault terkunci otomatis karena tidak ada aktivitas');
      } else {
        updateLockChip();
      }
    } catch (e) { /* backend mati: abaikan */ }
  }, 10000);

  async function refreshStatus() {
    readyIds = new Set();
    if (vaultOpen()) {
      try {
        (await api('/api/vault/list', {})).entries.forEach(e => { if (e.hasPassword || e.privateKeyPath) readyIds.add(e.id); });
      } catch (e) { /* vault mungkin terkunci lagi */ }
    }
    updateBar();
    rerender();
  }

  async function checkReach() {
    if (!(await ensureBackend()) || checking) return;
    const hosts = [...collectHosts().values()].map(h => ({ ip: h.ip, port: h.port }));
    checking = true;
    updateBar();
    try {
      const r = await api('/api/hosts/check', { hosts });
      reach = new Map(Object.entries(r.results));
      showToast(`Cek koneksi selesai: ${[...reach.values()].filter(Boolean).length} dari ${reach.size} terjangkau`);
    } catch (e) {
      showToast(e.message);
    }
    checking = false;
    updateBar();
    rerender();
  }

  // Penanda untuk kartu/tabel
  const badge = item => {
    if (!item.ssh_ip || !vaultOpen()) return '';
    const v = verified.get(hostId(item));
    if (v && v.status === 'auth') return '<span class="sc-badge bad" title="Hasil test: username/password ditolak server. Perbaiki lewat Kelola vault">✘ Kredensial salah</span>';
    if (v && v.status === 'ok') return '<span class="sc-badge ready" title="Login berhasil pada test terakhir">✔ Terverifikasi</span>';
    return isReady(item)
      ? '<span class="sc-badge ready" title="Kredensial tersimpan di vault: klik 📁/⌨️ langsung konek">✔ Siap konek</span>'
      : '<span class="sc-badge none" title="Belum ada kredensial di vault">Belum ada kredensial</span>';
  };
  const dot = item => {
    const r = reach.get(hostId(item));
    const cls = r === true ? 'up' : r === false ? 'down' : 'unk';
    const tip = r === true ? 'Port SSH terjangkau' : r === false ? 'Tidak terjangkau (timeout/ditolak)' : 'Belum dicek — klik "Cek koneksi"';
    return `<span class="sc-dot ${cls}" title="${tip}"></span>`;
  };

  // ---------- API publik ----------
  return {
    reset() { targets = []; },
    reg(prod, item) { targets.push({ prod, item }); return targets.length - 1; },
    isReady, isBad, badge, dot, refreshStatus,
    openSftp: (idx, ev) => openTarget(targets[idx], 'sftp', ev),
    openTerminal: (idx, ev) => openTarget(targets[idx], 'ssh', ev),
    vaultToggle,
    init: checkBackend
  };
})();

document.addEventListener('DOMContentLoaded', () => Remote.init());
