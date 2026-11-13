/**
 * Dashboard Aplikasi Daerah per Produk
 * Logika Filter, Render, dan Interaktivitas
 */

// Helper parser koneksi SSH dari teks/HTML
function parseSSHConnection(str) {
  if (!str) return { ssh_ip: '', ssh_port: '22' };
  const ipMatch = str.match(/IP\s*:\s*([^\s<]+)/i);
  const portMatch = str.match(/PORT\s*:\s*([0-9]+)/i);
  return {
    ssh_ip: ipMatch ? ipMatch[1].trim() : '',
    ssh_port: portMatch ? portMatch[1].trim() : '22'
  };
}

// Helper parser koneksi DB dari teks/HTML
function parseDBConnection(str) {
  if (!str) return { db_ip: '', db_port: '3306' };
  const ipMatch = str.match(/IP\s*:\s*([^\s<]+)/i);
  const portMatch = str.match(/PORT\s*:\s*([0-9]+)/i);
  return {
    db_ip: ipMatch ? ipMatch[1].trim() : '',
    db_port: portMatch ? portMatch[1].trim() : '3306'
  };
}

// Fungsi normalisasi dataset agar mendukung:
// 1. Format mentah list-daerah.json ({ draw, recordsTotal, data: [...] })
// 2. Format flat array ([ {...}, {...} ])
// 3. Format terkelompok per produk ({ BPHTB: [...], ... })
function normalizeData(raw) {
  if (!raw) return {};

  let items = [];
  if (Array.isArray(raw)) {
    items = raw;
  } else if (raw && Array.isArray(raw.data)) {
    items = raw.data;
  } else if (raw && typeof raw === 'object') {
    const keys = Object.keys(raw);
    if (keys.length > 0 && Array.isArray(raw[keys[0]])) {
      // Pastikan setiap item memiliki ssh_ip, ssh_port, db_ip, db_port
      let needsFix = false;
      const grouped = {};
      keys.forEach(k => {
        grouped[k] = raw[k].map(item => {
          const ssh = parseSSHConnection(item.ip_port_ssh_akses_tv_production);
          const db = parseDBConnection(item.ip_port_db_production);
          return {
            ...item,
            ssh_ip: item.ssh_ip || ssh.ssh_ip,
            ssh_port: item.ssh_port || ssh.ssh_port,
            db_ip: item.db_ip || db.db_ip,
            db_port: item.db_port || db.db_port
          };
        });
      });
      return grouped;
    }
  }

  const grouped = {};
  items.forEach(item => {
    const prod = item.produk || "LAINNYA";
    if (!grouped[prod]) grouped[prod] = [];

    const ssh = parseSSHConnection(item.ip_port_ssh_akses_tv_production);
    const db = parseDBConnection(item.ip_port_db_production);

    grouped[prod].push({
      ...item,
      ssh_ip: item.ssh_ip || ssh.ssh_ip,
      ssh_port: item.ssh_port || ssh.ssh_port,
      db_ip: item.db_ip || db.db_ip,
      db_port: item.db_port || db.db_port
    });
  });

  return grouped;
}

function escapeHtml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// Inisialisasi dataset dari window.DEFAULT_DATA jika ada
let dataset = (typeof window !== 'undefined' && window.DEFAULT_DATA) ? normalizeData(window.DEFAULT_DATA) : {};
let activeProduct = "ALL";
let activeServer = "ALL";
let activeDb = "ALL";
let activeCred = "ALL"; // ALL | ready | none
let searchQuery = "";
let currentView = "cards"; // 'cards' | 'table' | 'stats'

// Color styling per product
const productColors = {
  "BPHTB": { bg: "rgba(56, 189, 248, 0.15)", text: "#38bdf8", border: "#38bdf8" },
  "PBB-P2": { bg: "rgba(52, 211, 153, 0.15)", text: "#34d399", border: "#34d399" },
  "PDL": { bg: "rgba(251, 191, 36, 0.15)", text: "#fbbf24", border: "#fbbf24" },
  "RETRIBUSI GENERIK": { bg: "rgba(192, 132, 252, 0.15)", text: "#c084fc", border: "#c084fc" },
  "RETRIBUSI PASAR": { bg: "rgba(244, 114, 182, 0.15)", text: "#f472b6", border: "#f472b6" },
  "SISMIOP": { bg: "rgba(34, 211, 238, 0.15)", text: "#22d3ee", border: "#22d3ee" },
  "KARTU JAKARTA PINTAR": { bg: "rgba(251, 113, 133, 0.15)", text: "#fb7185", border: "#fb7185" },
  "V-TAX DASHBOARD PAJAK DAERAH": { bg: "rgba(129, 140, 248, 0.15)", text: "#818cf8", border: "#818cf8" },
  "DASHBOARD MONITORING": { bg: "rgba(45, 212, 191, 0.15)", text: "#2dd4bf", border: "#2dd4bf" },
  "GIS": { bg: "rgba(163, 230, 53, 0.15)", text: "#a3e635", border: "#a3e635" },
  "RETRIBUSI DAMKAR": { bg: "rgba(248, 113, 113, 0.15)", text: "#f87171", border: "#f87171" },
  "9-PAJAK DAERAH": { bg: "rgba(251, 146, 60, 0.15)", text: "#fb923c", border: "#fb923c" },
  "RETRIBUSI SAMPAH": { bg: "rgba(134, 239, 172, 0.15)", text: "#86efac", border: "#86efac" },
  "E-SIGN": { bg: "rgba(232, 121, 249, 0.15)", text: "#e879f9", border: "#e879f9" },
  "V-TAX WEB PELAYANAN": { bg: "rgba(96, 165, 250, 0.15)", text: "#60a5fa", border: "#60a5fa" },
  "PENDATAAN PBB-P2 (DB)": { bg: "rgba(250, 204, 21, 0.15)", text: "#facc15", border: "#facc15" },
  "PENDATAAN PBB-P2 (APP)": { bg: "rgba(148, 163, 184, 0.15)", text: "#94a3b8", border: "#94a3b8" }
};

function startApp() {
  if (typeof window !== 'undefined' && window.location && window.location.protocol.startsWith("http")) {
    // Sumber data utama: data/list-daerah.json (cache dimatikan agar selalu terbaru)
    fetch("data/list-daerah.json", { cache: "no-store" })
      .then(res => {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(json => {
        dataset = normalizeData(json);
        initDashboard();
      })
      .catch(err => {
        console.warn("Gagal memuat data/list-daerah.json, memakai data cadangan js/data.js:", err);
        initDashboard();
      });
  } else {
    initDashboard();
  }
}

// Inisialisasi baik jika DOM sudah ready atau belum
if (typeof document !== 'undefined') {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startApp);
  } else {
    startApp();
  }
}

function initDashboard() {
  if ((!dataset || Object.keys(dataset).length === 0) && typeof window !== 'undefined' && window.DEFAULT_DATA) {
    dataset = normalizeData(window.DEFAULT_DATA);
  } else {
    dataset = normalizeData(dataset);
  }

  setupEventListeners();
  populateServerFilter();
  updateKPIs();
  renderPills();
  renderContent();
  Remote.refreshStatus();
}

function setupEventListeners() {
  const searchInput = document.getElementById('searchInput');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      searchQuery = e.target.value.toLowerCase().trim();
      renderContent();
    });
  }

  const serverFilter = document.getElementById('serverFilter');
  if (serverFilter) {
    serverFilter.addEventListener('change', (e) => {
      activeServer = e.target.value;
      renderContent();
    });
  }

  const dbFilter = document.getElementById('dbFilter');
  if (dbFilter) {
    dbFilter.addEventListener('change', (e) => {
      activeDb = e.target.value;
      renderContent();
    });
  }

  const credFilter = document.getElementById('credFilter');
  if (credFilter) {
    credFilter.addEventListener('change', (e) => {
      activeCred = e.target.value;
      renderContent();
    });
  }

  const fileInput = document.getElementById('fileInput');
  if (fileInput) {
    fileInput.addEventListener('change', handleFileUpload);
  }
}

function handleFileUpload(e) {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (event) => {
    try {
      const parsed = JSON.parse(event.target.result);
      dataset = normalizeData(parsed);
      activeProduct = "ALL";
      populateServerFilter();
      updateKPIs();
      renderPills();
      renderContent();
      showToast(`Berhasil memuat file: ${file.name}`);
    } catch (err) {
      alert("Gagal membaca file JSON: " + err.message);
    }
  };
  reader.readAsText(file);
}

function populateServerFilter() {
  const select = document.getElementById('serverFilter');
  if (!select) return;

  const servers = new Set();
  Object.values(dataset).forEach(items => {
    items.forEach(x => {
      if (x.server) servers.add(x.server);
    });
  });

  select.innerHTML = '<option value="ALL">Semua Server</option>';
  [...servers].sort().forEach(s => {
    const opt = document.createElement('option');
    opt.value = s;
    opt.textContent = `Server: ${s}`;
    select.appendChild(opt);
  });
}

function updateKPIs() {
  const productKeys = Object.keys(dataset);
  const totalProdukEl = document.getElementById('kpiTotalProduk');
  if (totalProdukEl) totalProdukEl.textContent = productKeys.length;

  let totalDaerah = 0;
  const serverCounts = {};
  let mysqlCount = 0;
  let oracleCount = 0;

  productKeys.forEach(prod => {
    const items = dataset[prod];
    totalDaerah += items.length;
    items.forEach(item => {
      const s = item.server || "UNKNOWN";
      serverCounts[s] = (serverCounts[s] || 0) + 1;

      if (String(item.db_port) === "1521") {
        oracleCount++;
      } else {
        mysqlCount++;
      }
    });
  });

  const totalDaerahEl = document.getElementById('kpiTotalDaerah');
  if (totalDaerahEl) totalDaerahEl.textContent = totalDaerah;

  let topServer = "-";
  let topCount = 0;
  Object.entries(serverCounts).forEach(([s, count]) => {
    if (count > topCount) {
      topCount = count;
      topServer = s;
    }
  });

  const topServerEl = document.getElementById('kpiTopServer');
  if (topServerEl) topServerEl.textContent = topServer;

  const topServerDetailEl = document.getElementById('kpiTopServerDetail');
  if (topServerDetailEl) {
    topServerDetailEl.textContent = totalDaerah > 0 
      ? `${topCount} titik (${Math.round((topCount / totalDaerah) * 100)}%)`
      : "-";
  }

  const dbCountEl = document.getElementById('kpiDbCount');
  if (dbCountEl) {
    dbCountEl.textContent = `${mysqlCount} MySQL | ${oracleCount} Oracle`;
  }
}

function renderPills() {
  const container = document.getElementById('productPills');
  if (!container) return;
  container.innerHTML = "";

  let totalAll = 0;
  Object.values(dataset).forEach(items => totalAll += items.length);

  const allBtn = document.createElement('button');
  allBtn.className = `pill-btn ${activeProduct === 'ALL' ? 'active' : ''}`;
  allBtn.innerHTML = `Semua Produk <span class="pill-badge">${totalAll}</span>`;
  allBtn.onclick = () => {
    activeProduct = 'ALL';
    renderPills();
    renderContent();
  };
  container.appendChild(allBtn);

  Object.keys(dataset).sort().forEach(prod => {
    const count = dataset[prod].length;
    const btn = document.createElement('button');
    btn.className = `pill-btn ${activeProduct === prod ? 'active' : ''}`;
    btn.innerHTML = `${prod} <span class="pill-badge">${count}</span>`;
    btn.onclick = () => {
      activeProduct = prod;
      renderPills();
      renderContent();
    };
    container.appendChild(btn);
  });
}

function getFilteredData() {
  const result = {};

  Object.keys(dataset).sort().forEach(prod => {
    if (activeProduct !== "ALL" && activeProduct !== prod) return;

    const filteredItems = dataset[prod].filter(item => {
      if (activeServer !== "ALL" && item.server !== activeServer) return false;
      if (activeDb !== "ALL" && String(item.db_port) !== activeDb) return false;
      if (activeCred === "ready" && !Remote.isReady(item)) return false;
      if (activeCred === "none" && Remote.isReady(item)) return false;

      if (searchQuery) {
        const queryStr = [
          item.kota_kabupaten,
          item.kode_area,
          item.versi,
          item.server,
          item.ssh_ip,
          item.ssh_port,
          item.db_ip,
          item.db_port,
          item.am,
          item.nama,
          item.no_hp,
          item.add_ons,
          prod
        ].filter(Boolean).join(" ").toLowerCase();

        if (!queryStr.includes(searchQuery)) return false;
      }

      return true;
    });

    if (filteredItems.length > 0) {
      result[prod] = filteredItems;
    }
  });

  return result;
}

function switchView(view) {
  currentView = view;
  const cardsBtn = document.getElementById('viewCardsBtn');
  const tableBtn = document.getElementById('viewTableBtn');
  const statsBtn = document.getElementById('viewStatsBtn');

  if (cardsBtn) cardsBtn.classList.toggle('active', view === 'cards');
  if (tableBtn) tableBtn.classList.toggle('active', view === 'table');
  if (statsBtn) statsBtn.classList.toggle('active', view === 'stats');
  renderContent();
}

function renderContent() {
  const container = document.getElementById('contentContainer');
  if (!container) return;

  Remote.reset();
  const filtered = getFilteredData();
  const totalItems = Object.values(filtered).reduce((acc, curr) => acc + curr.length, 0);

  if (totalItems === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <h3>Tidak Ada Data Ditemukan</h3>
        <p>Silakan sesuaikan kata kunci pencarian atau reset filter di atas.</p>
      </div>
    `;
    return;
  }

  if (currentView === "cards") {
    renderCardsView(container, filtered);
  } else if (currentView === "table") {
    renderTableView(container, filtered);
  } else if (currentView === "stats") {
    renderStatsView(container, filtered);
  }
}

function getServerBadgeClass(server) {
  if (!server) return "badge";
  const s = server.toUpperCase();
  if (s.includes("DINAS")) return "badge badge-server-dinas";
  if (s.includes("VM")) return "badge badge-server-vm";
  return "badge badge-server-colo";
}

// Tombol SFTP & terminal SSH per server (diproses oleh js/remote.js)
function remoteBtns(prod, item) {
  const idx = Remote.reg(prod, item);
  return `
    <button class="copy-btn" onclick="Remote.openSftp(${idx}, event)" title="File manager SFTP (Shift+klik = isi kredensial manual)">📁</button>
    <button class="copy-btn" onclick="Remote.openTerminal(${idx}, event)" title="Terminal SSH lokal (Shift+klik = isi kredensial manual)">⌨️</button>`;
}

// Kartu server ringkas: hanya info penting; detail (kontak, DB, URL, catatan akses) dilipat.
function renderServerCard(prod, item) {
  const hasSsh = !!item.ssh_ip;
  const sshDisplay = hasSsh ? `${item.ssh_ip}:${item.ssh_port || '22'}` : '';
  const dbEngine = String(item.db_port) === "1521" ? "Oracle" : "MySQL";
  const dbDisplay = item.db_ip ? `${item.db_ip}:${item.db_port || '3306'}` : '';
  const bad = Remote.isBad(item);
  const ready = Remote.isReady(item) && !bad;
  const accessNotes = item.ip_port_ssh_akses_tv_production
    ? item.ip_port_ssh_akses_tv_production.replace(/<br\s*[\/]?>/gi, '\r\n')
    : '';
  const idx = hasSsh ? Remote.reg(prod, item) : -1;

  const hasDetail = item.nama || item.am || item.no_hp || dbDisplay || item.url_aplikasi_publik || item.url_cek_tagihan || item.add_ons || accessNotes;

  return `
    <div class="card-item sc ${ready ? 'is-ready' : ''} ${bad ? 'is-bad' : ''}">
      <div class="sc-head">
        <div class="daerah-name">${escapeHtml(item.kota_kabupaten)}</div>
        ${Remote.badge(item)}
      </div>
      <div class="sc-meta">
        ${item.kode_area ? `<span class="badge badge-area">Area ${escapeHtml(item.kode_area)}</span>` : ''}
        ${item.versi ? `<span class="badge badge-version">${escapeHtml(item.versi)}</span>` : ''}
        ${item.server ? `<span class="${getServerBadgeClass(item.server)}">${escapeHtml(item.server)}</span>` : ''}
      </div>

      ${hasSsh ? `
        <div class="sc-host">
          ${Remote.dot(item)}
          <code title="Host SSH">${escapeHtml(sshDisplay)}</code>
        </div>
        <div class="sc-actions">
          <button class="sc-btn ${ready ? 'ready' : ''}" onclick="Remote.openSftp(${idx}, event)" title="File manager SFTP (Shift+klik = isi kredensial manual)">📁 File</button>
          <button class="sc-btn ${ready ? 'ready' : ''}" onclick="Remote.openTerminal(${idx}, event)" title="Terminal SSH lokal (Shift+klik = isi kredensial manual)">⌨️ Terminal</button>
        </div>
      ` : '<div class="sc-nossh">Tidak ada akses SSH</div>'}

      ${hasDetail ? `
        <details class="sc-more">
          <summary>Detail</summary>
          <div class="sc-detail">
            ${(item.nama || item.am || item.no_hp) ? `
              <div class="sc-row">
                ${item.nama ? `<span>👤 ${escapeHtml(item.nama)}</span>` : ''}
                ${item.no_hp ? `<span>📞 ${escapeHtml(item.no_hp)}</span>` : ''}
                ${item.am ? `<span>👔 AM: ${escapeHtml(item.am)}</span>` : ''}
              </div>` : ''}
            ${item.add_ons ? `<div class="sc-row"><span class="badge sc-addon">${escapeHtml(item.add_ons)}</span></div>` : ''}
            ${dbDisplay ? `
              <div class="sc-row">
                <span class="sc-label">🗄️ DB ${dbEngine}</span><code>${escapeHtml(dbDisplay)}</code>
                <button class="copy-btn" onclick="copyText('${dbDisplay}', 'Koneksi Database disalin!')" title="Salin IP:Port DB">📋</button>
              </div>` : ''}
            ${item.url_aplikasi_publik ? `<div class="sc-row"><span class="sc-label">🌐 Publik</span><span class="card-url-link">${item.url_aplikasi_publik}</span></div>` : ''}
            ${item.url_cek_tagihan ? `<div class="sc-row"><span class="sc-label">🧾 Tagihan</span><span class="card-url-link">${item.url_cek_tagihan}</span></div>` : ''}
            ${accessNotes ? `
              <details class="sc-notes">
                <summary>🔑 Catatan akses & TV</summary>
                <pre>${escapeHtml(accessNotes)}</pre>
              </details>` : ''}
          </div>
        </details>
      ` : ''}
    </div>`;
}

function renderCardsView(container, data) {
  let html = "";

  Object.keys(data).forEach(prod => {
    const items = data[prod];
    const color = productColors[prod] || { bg: "rgba(56, 189, 248, 0.15)", text: "#38bdf8" };
    const readyCount = items.filter(i => Remote.isReady(i)).length;

    html += `
      <div class="product-section">
        <div class="product-header">
          <div class="product-title-area">
            <span class="product-title">${prod}</span>
            <span class="product-count-badge" style="background:${color.bg}; color:${color.text}">${items.length} daerah</span>
            ${readyCount ? `<span class="product-count-badge sc-ready-count">✔ ${readyCount} siap konek</span>` : ''}
          </div>
        </div>

        <div class="cards-grid">
          ${items.map(item => renderServerCard(prod, item)).join('')}
        </div>
      </div>
    `;
  });

  container.innerHTML = html;
}

function renderTableView(container, data) {
  let rows = [];
  let no = 1;

  Object.keys(data).forEach(prod => {
    data[prod].forEach(item => {
      const sshDisplay = item.ssh_ip ? `${item.ssh_ip}:${item.ssh_port || '22'}` : '-';
      const dbDisplay = item.db_ip ? `${item.db_ip}:${item.db_port || '3306'}` : '-';
      const dbEngine = String(item.db_port) === "1521" ? "Oracle" : "MySQL";

      rows.push(`
        <tr>
          <td style="color:var(--text-muted); font-size:0.8rem; width:40px;">${no++}</td>
          <td><strong>${prod}</strong></td>
          <td>
            <strong>${item.kota_kabupaten}</strong>
            ${item.nama ? `<div style="font-size:0.72rem; color:var(--text-muted)">👤 ${item.nama}</div>` : ''}
          </td>
          <td>${item.kode_area ? `<span class="badge badge-area">${item.kode_area}</span>` : '-'}</td>
          <td>${item.versi ? `<span class="badge badge-version">${item.versi}</span>` : '-'}</td>
          <td>${item.server ? `<span class="${getServerBadgeClass(item.server)}">${item.server}</span>` : '-'}</td>
          <td>
            <div style="display:flex; align-items:center; gap:0.4rem;">
              <span class="table-code">${sshDisplay}</span>
              ${item.ssh_ip ? `
                ${Remote.dot(item)}${Remote.isReady(item) ? '<span class="sc-badge ready">✔</span>' : ''}
                ${remoteBtns(prod, item)}
              ` : ''}
            </div>
          </td>
          <td>
            <div style="display:flex; align-items:center; gap:0.4rem;">
              <span class="table-code">${dbDisplay}</span>
              <span style="font-size:0.75rem; color:var(--text-secondary)">(${dbEngine})</span>
              ${item.db_ip ? `
                <button class="copy-btn" onclick="copyText('${dbDisplay}', 'DB disalin!')" title="Salin IP DB">📋</button>
              ` : ''}
            </div>
          </td>
        </tr>
      `);
    });
  });

  container.innerHTML = `
    <div class="table-container">
      <table>
        <thead>
          <tr>
            <th>No</th>
            <th>Produk</th>
            <th>Kota / Kabupaten</th>
            <th>Kode Area</th>
            <th>Versi</th>
            <th>Server</th>
            <th>SSH (IP:Port)</th>
            <th>Database (IP:Port)</th>
          </tr>
        </thead>
        <tbody>
          ${rows.join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderStatsView(container, data) {
  const prodCounts = {};
  const serverCounts = {};
  const versionCounts = {};
  let total = 0;

  Object.keys(data).forEach(prod => {
    data[prod].forEach(item => {
      total++;
      prodCounts[prod] = (prodCounts[prod] || 0) + 1;
      const s = item.server || "Belum Ditentukan";
      serverCounts[s] = (serverCounts[s] || 0) + 1;
      const v = item.versi || "Tanpa Versi";
      versionCounts[v] = (versionCounts[v] || 0) + 1;
    });
  });

  function createBarGroup(obj, title, accentColor) {
    const sorted = Object.entries(obj).sort((a,b) => b[1] - a[1]);
    return `
      <div class="stat-box">
        <h3>${title}</h3>
        <div style="display:flex; flex-direction:column; gap:1rem;">
          ${sorted.map(([key, val]) => {
            const pct = Math.round((val / total) * 100);
            return `
              <div class="bar-row">
                <div class="bar-info">
                  <span>${key}</span>
                  <span>${val} titik (${pct}%)</span>
                </div>
                <div class="progress-track">
                  <div class="progress-fill" style="width: ${pct}%; background: ${accentColor};"></div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  container.innerHTML = `
    <div class="stats-container">
      ${createBarGroup(prodCounts, "Distribusi per Produk", "var(--accent-blue)")}
      ${createBarGroup(serverCounts, "Distribusi Tipe Server", "var(--accent-green)")}
      ${createBarGroup(versionCounts, "Distribusi Versi Aplikasi", "var(--accent-purple)")}
    </div>
  `;
}

function copyText(text, msg) {
  if (!text) return;
  if (navigator && navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => {
      showToast(msg || "Berhasil disalin!");
    }).catch(() => {
      fallbackCopy(text, msg);
    });
  } else {
    fallbackCopy(text, msg);
  }
}

function fallbackCopy(text, msg) {
  const textarea = document.createElement('textarea');
  textarea.value = text;
  document.body.appendChild(textarea);
  textarea.select();
  try {
    document.execCommand('copy');
    showToast(msg || "Berhasil disalin!");
  } catch (e) {
    prompt("Salin teks di bawah:", text);
  }
  document.body.removeChild(textarea);
}

function showToast(msg) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  const msgEl = document.getElementById('toastMsg');
  if (msgEl) msgEl.textContent = msg;
  toast.classList.add('show');
  setTimeout(() => {
    toast.classList.remove('show');
  }, 2500);
}

function toggleTheme() {
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  const themeIcon = document.getElementById('themeIcon');
  if (isLight) {
    document.documentElement.removeAttribute('data-theme');
    if (themeIcon) themeIcon.textContent = '☀️';
    try { localStorage.setItem('theme', 'dark'); } catch (e) {}
  } else {
    document.documentElement.setAttribute('data-theme', 'light');
    if (themeIcon) themeIcon.textContent = '🌙';
    try { localStorage.setItem('theme', 'light'); } catch (e) {}
  }
}

function exportCSV() {
  const filtered = getFilteredData();
  const header = ["No", "Produk", "Kota_Kabupaten", "Kode_Area", "Versi", "Server", "AM", "PIC", "No_HP", "SSH_IP", "SSH_Port", "DB_IP", "DB_Port"];
  let rows = [header.join(",")];
  let no = 1;

  Object.keys(filtered).forEach(prod => {
    filtered[prod].forEach(item => {
      const row = [
        no++,
        `"${prod}"`,
        `"${item.kota_kabupaten}"`,
        `"${item.kode_area || ''}"`,
        `"${item.versi || ''}"`,
        `"${item.server || ''}"`,
        `"${item.am || ''}"`,
        `"${item.nama || ''}"`,
        `"${item.no_hp || ''}"`,
        `"${item.ssh_ip || ''}"`,
        `"${item.ssh_port || ''}"`,
        `"${item.db_ip || ''}"`,
        `"${item.db_port || ''}"`
      ].join(',');
      rows.push(row);
    });
  });

  const csvContent = rows.join("\r\r\n");
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', 'daftar-daerah-per-produk.csv');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

try {
  if (localStorage.getItem('theme') === 'light') {
    document.documentElement.setAttribute('data-theme', 'light');
    const themeIcon = document.getElementById('themeIcon');
    if (themeIcon) themeIcon.textContent = '🌙';
  }
} catch (e) {}
