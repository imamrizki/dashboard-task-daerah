// Pengurai Textile (format teks Redmine) menjadi pohon node sederhana. Renderer membangun elemen React dari pohon ini,
// jadi tidak ada HTML mentah yang disisipkan (aman dari skrip di isi ticket). Mendukung subset yang dipakai sehari-hari:
// h1.–h6., p., bq., kutipan "> ", daftar * / # bertingkat, tabel |a|b|, <pre>, serta inline *tebal*, _miring_, +garis bawah+,
// -coret-, @kode@, ??kutipan??, ^sup^, ~sub~, "teks":url, URL polos, !gambar!, dan rujukan #123.

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'br' }
  | { t: 'b' | 'i' | 'u' | 's' | 'cite' | 'sup' | 'sub'; c: Inline[] }
  | { t: 'code'; v: string }
  | { t: 'link'; href: string; c: Inline[] }
  | { t: 'img'; src: string; alt: string }
  | { t: 'issue'; id: number }

export interface ListItem {
  c: Inline[]
  sub: Block | null
}

export type Block =
  | { t: 'p'; c: Inline[] }
  | { t: 'h'; level: number; c: Inline[] }
  | { t: 'quote'; c: Block[] }
  | { t: 'pre'; v: string }
  | { t: 'list'; ordered: boolean; items: ListItem[] }
  | { t: 'table'; rows: { head: boolean; c: Inline[] }[][] }

// ---------- inline ----------

const URL_TAIL = /[.,;:!?)\]}'"]+$/

function trimUrl(url: string): { url: string; rest: string } {
  const tail = URL_TAIL.exec(url)?.[0] ?? ''
  return tail ? { url: url.slice(0, -tail.length), rest: tail } : { url, rest: '' }
}

const PHRASES: { mark: string; t: 'b' | 'i' | 'u' | 's' | 'cite' | 'sup' | 'sub' }[] = [
  { mark: '**', t: 'b' },
  { mark: '__', t: 'i' },
  { mark: '??', t: 'cite' },
  { mark: '*', t: 'b' },
  { mark: '_', t: 'i' },
  { mark: '+', t: 'u' },
  { mark: '-', t: 's' },
  { mark: '^', t: 'sup' },
  { mark: '~', t: 'sub' }
]

// Penanda frasa hanya berlaku di batas kata: sebelum pembuka bukan huruf/angka, sesudah penutup bukan huruf/angka.
const isWordChar = (ch: string | undefined) => !!ch && /[\p{L}\p{N}]/u.test(ch)
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

interface Hit {
  start: number
  end: number
  node: Inline
  // Sisa teks di belakang node (mis. tanda baca yang tidak ikut URL).
  tail?: string
}

function findPhrase(s: string, from: number): Hit | null {
  let best: Hit | null = null
  for (const { mark, t } of PHRASES) {
    const re = new RegExp(`${esc(mark)}(?=\\S)([\\s\\S]*?\\S)${esc(mark)}`, 'g')
    re.lastIndex = from
    for (let m = re.exec(s); m; m = re.exec(s)) {
      const start = m.index
      const end = start + m[0].length
      const before = s[start - 1]
      const after = s[end]
      // Pembuka di awal kata, penutup di akhir kata, dan tidak menempel penanda yang sama (mis. "***").
      if (!isWordChar(before) && before !== mark[0] && !isWordChar(after) && after !== mark[0] && !m[1]!.includes('\n\n')) {
        if (!best || start < best.start) best = { start, end, node: { t, c: parseInline(m[1]!) } }
        break
      }
      re.lastIndex = start + 1
    }
  }
  return best
}

const TOKENS: { re: RegExp; make: (m: RegExpExecArray) => Hit | null }[] = [
  // @kode@ (isi tidak diurai lagi)
  {
    re: /@([^@\n]+)@/g,
    make: (m) => (isWordChar(m.input[m.index - 1]) ? null : { start: m.index, end: m.index + m[0].length, node: { t: 'code', v: m[1]! } })
  },
  // !gambar! atau !gambar(alt)! dengan kelas/perataan opsional (!>img.png!)
  {
    re: /!([<>=]?(?:\([^)\s]*\))?)([^\s!()]+?)(?:\(([^)]*)\))?!(?::(\S+))?/g,
    make: (m) => {
      if (isWordChar(m.input[m.index - 1])) return null
      const src = m[2]!
      if (!/\.[a-z0-9]{2,5}$/i.test(src) && !/^https?:\/\//i.test(src)) return null
      const img: Inline = { t: 'img', src, alt: m[3] ?? src }
      if (m[4]) {
        const { url, rest } = trimUrl(m[4])
        return { start: m.index, end: m.index + m[0].length - rest.length, node: { t: 'link', href: url, c: [img] } }
      }
      return { start: m.index, end: m.index + m[0].length, node: img }
    }
  },
  // "teks":url
  {
    re: /"([^"\n]+)":((?:https?:\/\/|mailto:)[^\s<>"]+)/g,
    make: (m) => {
      const { url, rest } = trimUrl(m[2]!)
      return { start: m.index, end: m.index + m[0].length - rest.length, node: { t: 'link', href: url, c: parseInline(m[1]!) } }
    }
  },
  // URL polos
  {
    re: /https?:\/\/[^\s<>"]+/g,
    make: (m) => {
      const { url, rest } = trimUrl(m[0])
      return { start: m.index, end: m.index + m[0].length - rest.length, node: { t: 'link', href: url, c: [{ t: 'text', v: url }] } }
    }
  },
  // rujukan task #123
  {
    re: /#(\d{1,9})\b/g,
    make: (m) =>
      isWordChar(m.input[m.index - 1]) || m.input[m.index - 1] === '&'
        ? null
        : { start: m.index, end: m.index + m[0].length, node: { t: 'issue', id: Number(m[1]) } }
  }
]

function findToken(s: string, from: number): Hit | null {
  let best: Hit | null = null
  for (const { re, make } of TOKENS) {
    re.lastIndex = from
    for (let m = re.exec(s); m; m = re.exec(s)) {
      const hit = make(m)
      if (hit) {
        if (!best || hit.start < best.start) best = hit
        break
      }
      re.lastIndex = m.index + 1
    }
  }
  return best
}

function pushText(out: Inline[], v: string): void {
  if (!v) return
  const parts = v.split('\n')
  parts.forEach((p, i) => {
    if (i > 0) out.push({ t: 'br' })
    if (!p) return
    const last = out[out.length - 1]
    if (last?.t === 'text') last.v += p
    else out.push({ t: 'text', v: p })
  })
}

export function parseInline(s: string): Inline[] {
  const out: Inline[] = []
  let pos = 0
  while (pos < s.length) {
    const tok = findToken(s, pos)
    const phr = findPhrase(s, pos)
    // Yang mulai paling awal dipakai; bila sama, token (kode, tautan, gambar) didahulukan agar isinya tidak dipecah penanda frasa.
    const hit = tok && (!phr || tok.start <= phr.start) ? tok : phr
    if (!hit) break
    pushText(out, s.slice(pos, hit.start))
    out.push(hit.node)
    pos = hit.end
  }
  pushText(out, s.slice(pos))
  return out
}

// ---------- blok ----------

const LIST_RE = /^([*#]+)\s+(.*)$/
const HEAD_RE = /^h([1-6])(?:\([^)]*\))?[<>=]*\.\s+([\s\S]*)$/
const BQ_RE = /^bq(?:\([^)]*\))?\.\s+([\s\S]*)$/
const P_RE = /^p(?:\([^)]*\))?[<>=]*\.\s+([\s\S]*)$/

function parseList(lines: string[]): Block {
  // Bangun daftar bertingkat dari baris "* a", "** b", "# c".
  const root: { ordered: boolean; items: ListItem[] } = { ordered: lines[0]!.trimStart().startsWith('#'), items: [] }
  const stack: { depth: number; list: { ordered: boolean; items: ListItem[] } }[] = [{ depth: 1, list: root }]
  for (const raw of lines) {
    const m = LIST_RE.exec(raw.trimStart())
    if (!m) {
      // Baris lanjutan: digabung ke item terakhir.
      const top = stack[stack.length - 1]!.list
      const item = top.items[top.items.length - 1]
      if (item) item.c.push({ t: 'br' }, ...parseInline(raw.trim()))
      continue
    }
    const depth = m[1]!.length
    const ordered = m[1]!.endsWith('#')
    while (stack.length > 1 && depth < stack[stack.length - 1]!.depth) stack.pop()
    let top = stack[stack.length - 1]!
    if (depth > top.depth) {
      const parent = top.list.items[top.list.items.length - 1]
      const list = { ordered, items: [] as ListItem[] }
      if (parent) parent.sub = { t: 'list', ...list }
      // Rujukan ke objek yang sama agar item berikutnya masuk ke sub-daftar ini.
      const sub = parent?.sub as { t: 'list'; ordered: boolean; items: ListItem[] } | undefined
      top = { depth, list: sub ?? list }
      stack.push(top)
    }
    top.list.items.push({ c: parseInline(m[2]!), sub: null })
  }
  return { t: 'list', ...root }
}

function parseTable(lines: string[]): Block {
  const rows = lines
    .filter((l) => !/^\|?[-\s|:]+\|?$/.test(l.trim()) || !l.includes('-'))
    .map((l) => {
      const body = l.trim().replace(/^\|/, '').replace(/\|$/, '')
      return body.split('|').map((cell) => {
        const head = /^_\.\s?/.test(cell.trimStart())
        const text = cell
          .trimStart()
          .replace(/^_\.\s?/, '')
          .replace(/^[<>=^~]+\.\s?/, '')
          .trim()
        return { head, c: parseInline(text) }
      })
    })
  return { t: 'table', rows }
}

// Mengelompokkan baris satu potongan (dipisah baris kosong) menjadi paragraf, daftar, tabel, dan kutipan "> ".
function parseChunk(chunk: string, out: Block[]): void {
  const first = chunk.trimStart()
  const h = HEAD_RE.exec(first)
  if (h) return void out.push({ t: 'h', level: Number(h[1]), c: parseInline(h[2]!.trim()) })
  const bq = BQ_RE.exec(first)
  if (bq) return void out.push({ t: 'quote', c: [{ t: 'p', c: parseInline(bq[1]!.trim()) }] })
  const p = P_RE.exec(first)
  if (p) chunk = p[1]!

  const lines = chunk.split('\n')
  let i = 0
  while (i < lines.length) {
    const line = lines[i]!
    const take = (test: (l: string) => boolean) => {
      const group: string[] = []
      while (i < lines.length && test(lines[i]!)) group.push(lines[i++]!)
      return group
    }
    if (LIST_RE.test(line.trimStart())) {
      // Baris berikut yang bukan daftar/tabel/kutipan dianggap lanjutan item.
      const group = take((l) => LIST_RE.test(l.trimStart()) || (l.trim() !== '' && !l.trimStart().startsWith('|') && !l.startsWith('>') && /^\s+\S/.test(l)))
      out.push(parseList(group))
    } else if (line.trimStart().startsWith('|')) {
      out.push(parseTable(take((l) => l.trimStart().startsWith('|'))))
    } else if (line.startsWith('>')) {
      const group = take((l) => l.startsWith('>')).map((l) => l.replace(/^> ?/, ''))
      out.push({ t: 'quote', c: parseTextile(group.join('\n')) })
    } else {
      const group = take((l) => !LIST_RE.test(l.trimStart()) && !l.trimStart().startsWith('|') && !l.startsWith('>'))
      const text = group.join('\n').trim()
      if (text) out.push({ t: 'p', c: parseInline(text) })
    }
  }
}

export function parseTextile(src: string): Block[] {
  const text = src.replace(/\r\n?/g, '\n')
  const out: Block[] = []
  // Blok <pre> (boleh berisi <code class="...">) diambil utuh lebih dulu; isinya tidak diurai.
  const PRE = /<pre(?:\s[^>]*)?>\s*(?:<code(?:\s[^>]*)?>)?([\s\S]*?)(?:<\/code>\s*)?<\/pre>/gi
  let last = 0
  for (const m of text.matchAll(PRE)) {
    const start = m.index ?? 0
    parsePlain(text.slice(last, start), out)
    out.push({ t: 'pre', v: m[1]!.replace(/^\n/, '').replace(/\n\s*$/, '') })
    last = start + m[0].length
  }
  parsePlain(text.slice(last), out)
  return out
}

function parsePlain(text: string, out: Block[]): void {
  for (const chunk of text.split(/\n[ \t]*\n/)) if (chunk.trim()) parseChunk(chunk.replace(/^\n+|\n+$/g, ''), out)
}
