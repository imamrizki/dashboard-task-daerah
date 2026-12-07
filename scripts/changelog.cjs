// Catatan rilis: CHANGELOG.md -> release/changelog.html (halaman mandiri, tanpa dependensi).
//   node scripts/changelog.cjs           membuat release/changelog.html
//   node scripts/changelog.cjs --check   hanya memastikan versi package.json punya bagian di CHANGELOG.md
// Format yang dikenali: "## <versi> · <tanggal>", butir "- " (lanjutan baris diindentasi), paragraf biasa, **tebal**, `kode`.
const { readFileSync, writeFileSync, mkdirSync } = require('node:fs')
const { join } = require('node:path')

const ROOT = join(__dirname, '..')
const version = require(join(ROOT, 'package.json')).version

function fail(msg) {
  console.error(`\n[changelog] GAGAL: ${msg}\n`)
  process.exit(1)
}

function parse(md) {
  const out = { title: 'Catatan Rilis', intro: [], versions: [] }
  let cur = null
  let item = null
  let para = null
  const flush = () => {
    item = null
    para = null
  }
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, '')
    let m
    if ((m = /^#\s+(.+)$/.exec(line))) {
      out.title = m[1]
      flush()
    } else if ((m = /^##\s+(\d+\.\d+\.\d+)\s*(?:[·\-—|]\s*(.*))?$/.exec(line))) {
      cur = { version: m[1], date: (m[2] || '').trim(), blocks: [] }
      out.versions.push(cur)
      flush()
    } else if ((m = /^-\s+(.*)$/.exec(line))) {
      const target = cur ? cur.blocks : out.intro
      let list = target[target.length - 1]
      if (!list || list.type !== 'list' || para) list = { type: 'list', items: [] }
      if (target[target.length - 1] !== list) target.push(list)
      item = [m[1]]
      list.items.push(item)
      para = null
    } else if (line === '') {
      flush()
    } else if (item && /^\s+/.test(raw)) {
      item.push(line.trim())
    } else {
      const target = cur ? cur.blocks : out.intro
      if (!para) {
        para = { type: 'p', lines: [] }
        target.push(para)
      }
      item = null
      para.lines.push(line.trim())
    }
  }
  return out
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const inline = (s) =>
  esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(https?:\/\/[^\s<]+[^\s<.,;:)])/g, '<a href="$1">$1</a>')

const blocks = (bs) =>
  bs
    .map((b) => (b.type === 'list' ? `<ul>${b.items.map((i) => `<li>${inline(i.join(' '))}</li>`).join('')}</ul>` : `<p>${inline(b.lines.join(' '))}</p>`))
    .join('\n')

function html(doc) {
  const latest = doc.versions[0]
  const nav = doc.versions.map((v) => `<a href="#v${v.version}">${v.version}</a>`).join('')
  const sections = doc.versions
    .map(
      (v, i) => `<section id="v${v.version}">
<h2><a href="#v${v.version}">Versi ${v.version}</a>${i === 0 ? ' <span class="tag">terbaru</span>' : ''}${v.date ? ` <span class="date">${esc(v.date)}</span>` : ''}</h2>
${blocks(v.blocks)}
</section>`
    )
    .join('\n')
  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(doc.title)}${latest ? ` · ${latest.version}` : ''}</title>
<style>
:root { color-scheme: light dark; --bg: #f6f7f9; --card: #fff; --text: #1d2430; --muted: #667085; --border: #e3e6eb; --accent: #6d4ed6; }
@media (prefers-color-scheme: dark) { :root { --bg: #15181e; --card: #1d2129; --text: #e6e8ec; --muted: #9aa3b2; --border: #2c323d; --accent: #a58bff; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.6 "Segoe UI", system-ui, sans-serif; }
main { max-width: 820px; margin: 0 auto; padding: 28px 20px 60px; }
h1 { font-size: 22px; margin: 0 0 4px; }
.sub { color: var(--muted); margin: 0 0 16px; }
nav { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 18px; }
nav a { padding: 2px 10px; border: 1px solid var(--border); border-radius: 999px; background: var(--card); color: var(--text); text-decoration: none; font-size: 12.5px; }
nav a:hover { border-color: var(--accent); }
section { background: var(--card); border: 1px solid var(--border); border-left: 4px solid var(--border); border-radius: 10px; padding: 14px 18px; margin-bottom: 12px; scroll-margin-top: 12px; }
section:first-of-type, section:target { border-left-color: var(--accent); }
h2 { font-size: 16px; margin: 0 0 6px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
h2 a { color: inherit; text-decoration: none; }
.tag { font-size: 11px; font-weight: 600; color: #fff; background: var(--accent); border-radius: 999px; padding: 1px 8px; }
.date { font-size: 12.5px; font-weight: 400; color: var(--muted); }
ul { margin: 4px 0; padding-left: 20px; }
li { margin: 3px 0; }
p { margin: 6px 0; }
code { font: 12.5px Consolas, monospace; background: var(--bg); border: 1px solid var(--border); border-radius: 4px; padding: 0 4px; }
a { color: var(--accent); }
</style>
</head>
<body>
<main>
<h1>${esc(doc.title)}</h1>
<p class="sub">Versi terbaru: <b>${latest ? latest.version : '-'}</b>. Pembaruan otomatis dari server internal.</p>
<nav>${nav}</nav>
${sections}
</main>
</body>
</html>
`
}

const doc = parse(readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8'))
const entry = doc.versions.find((v) => v.version === version)
if (!entry || entry.blocks.length === 0)
  fail(`CHANGELOG.md belum punya catatan untuk versi ${version}. Tambahkan bagian "## ${version} · <tanggal>" berisi daftar perubahan.`)
if (doc.versions[0].version !== version) fail(`bagian teratas CHANGELOG.md (${doc.versions[0].version}) harus versi ${version}.`)
if (process.argv.includes('--check')) {
  console.log(`[changelog] catatan versi ${version} ada.`)
} else {
  mkdirSync(join(ROOT, 'release'), { recursive: true })
  writeFileSync(join(ROOT, 'release', 'changelog.html'), html(doc))
  console.log(`[changelog] release/changelog.html dibuat (${doc.versions.length} versi).`)
}
