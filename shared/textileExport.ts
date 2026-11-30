// Mengubah teks Textile (isi catatan) ke format lain untuk disalin: teks biasa, Markdown, WhatsApp, dan HTML.
// Memakai pohon dari parseTextile, jadi hasilnya sama dengan yang terlihat di Pratinjau.
import { parseTextile, type Block, type Inline } from './textile'

export type ExportFormat = 'plain' | 'markdown' | 'whatsapp' | 'textile' | 'html'

export interface ExportOpts {
  // Judul catatan; disertakan sebagai judul utama bila diisi.
  title?: string
  // URL task Redmine untuk rujukan #123 (Markdown/HTML menjadi tautan). Tanpa ini tetap teks "#123".
  issueUrl?: (id: number) => string
}

const SAFE_URL = /^(https?:|mailto:)/i

// ---------- teks biasa & WhatsApp (berbagi kerangka, beda penanda) ----------

interface Marks {
  b: (s: string) => string
  i: (s: string) => string
  s: (s: string) => string
  code: (s: string) => string
  pre: (s: string) => string
  h: (s: string, level: number) => string
  bullet: string
}

const PLAIN: Marks = {
  b: (s) => s,
  i: (s) => s,
  s: (s) => s,
  code: (s) => s,
  pre: (s) => s,
  h: (s) => s,
  bullet: '•'
}

// WhatsApp: *tebal*, _miring_, ~coret~, `kode`, ```blok```. Penanda harus menempel pada teks (tanpa spasi di tepi).
const wrapTight = (m: string) => (s: string) => {
  const t = s.trim()
  if (!t) return s
  const lead = s.slice(0, s.indexOf(t))
  return `${lead}${m}${t}${m}${s.slice(lead.length + t.length)}`
}

const WA: Marks = {
  b: wrapTight('*'),
  i: wrapTight('_'),
  s: wrapTight('~'),
  code: (s) => (s ? `\`${s}\`` : s),
  pre: (s) => '```' + s + '```',
  h: (s) => wrapTight('*')(s),
  bullet: '-'
}

function linkText(text: string, href: string): string {
  const t = text.trim()
  return !t || t === href || t === href.replace(/^mailto:/i, '') ? href : `${t} (${href})`
}

function inlineText(c: Inline[], m: Marks): string {
  return c
    .map((n) => {
      switch (n.t) {
        case 'text':
          return n.v
        case 'br':
          return '\n'
        case 'b':
          return m.b(inlineText(n.c, m))
        case 'i':
        case 'cite':
          return m.i(inlineText(n.c, m))
        case 's':
          return m.s(inlineText(n.c, m))
        case 'u':
        case 'sup':
        case 'sub':
          return inlineText(n.c, m)
        case 'code':
          return m.code(n.v)
        case 'link':
          return linkText(inlineText(n.c, PLAIN), n.href)
        case 'img':
          return n.alt || n.src
        case 'issue':
          return `#${n.id}`
      }
    })
    .join('')
}

function blocksText(blocks: Block[], m: Marks, indent = ''): string[] {
  const out: string[] = []
  for (const b of blocks) {
    switch (b.t) {
      case 'p':
        out.push(prefixLines(inlineText(b.c, m), indent))
        break
      case 'h':
        out.push(prefixLines(m.h(inlineText(b.c, m), b.level), indent))
        break
      case 'quote':
        out.push(prefixLines(blocksText(b.c, m).join('\n\n'), indent + '> '))
        break
      case 'pre':
        out.push(prefixLines(m.pre(b.v), indent))
        break
      case 'list':
        out.push(listText(b, m, indent).join('\n'))
        break
      case 'table':
        out.push(b.rows.map((r) => indent + r.map((cell) => (cell.head ? m.b(inlineText(cell.c, m)) : inlineText(cell.c, m)).trim()).join(' | ')).join('\n'))
        break
    }
  }
  return out
}

function listText(b: Extract<Block, { t: 'list' }>, m: Marks, indent: string): string[] {
  const lines: string[] = []
  b.items.forEach((it, k) => {
    const mark = b.ordered ? `${k + 1}.` : m.bullet
    const [first = '', ...rest] = inlineText(it.c, m).split('\n')
    const pad = ' '.repeat(mark.length + 1)
    lines.push(`${indent}${mark} ${first}`, ...rest.map((l) => `${indent}${pad}${l}`))
    if (it.sub) lines.push(...blocksText([it.sub], m, indent + '   '))
  })
  return lines
}

const prefixLines = (s: string, p: string) =>
  p
    ? s
        .split('\n')
        .map((l) => p + l)
        .join('\n')
    : s

// ---------- Markdown ----------

const mdEsc = (s: string) => s.replace(/([\\`*_[\]<])/g, '\\$1')

function inlineMd(c: Inline[], o: ExportOpts): string {
  return c
    .map((n) => {
      switch (n.t) {
        case 'text':
          return mdEsc(n.v)
        case 'br':
          return '  \n'
        case 'b':
          return wrapTight('**')(inlineMd(n.c, o))
        case 'i':
        case 'cite':
          return wrapTight('*')(inlineMd(n.c, o))
        case 's':
          return wrapTight('~~')(inlineMd(n.c, o))
        case 'u':
          return `<u>${inlineMd(n.c, o)}</u>`
        case 'sup':
          return `<sup>${inlineMd(n.c, o)}</sup>`
        case 'sub':
          return `<sub>${inlineMd(n.c, o)}</sub>`
        case 'code': {
          const ticks = n.v.includes('`') ? '``' : '`'
          return `${ticks}${n.v}${ticks}`
        }
        case 'link': {
          const text = inlineMd(n.c, o)
          return SAFE_URL.test(n.href) ? `[${text || n.href}](${n.href.replace(/\)/g, '%29')})` : text
        }
        case 'img':
          return SAFE_URL.test(n.src) ? `![${mdEsc(n.alt)}](${n.src})` : mdEsc(n.alt || n.src)
        case 'issue':
          return o.issueUrl ? `[#${n.id}](${o.issueUrl(n.id)})` : `#${n.id}`
      }
    })
    .join('')
}

function blocksMd(blocks: Block[], o: ExportOpts): string[] {
  return blocks.map((b) => {
    switch (b.t) {
      case 'p':
        return inlineMd(b.c, o)
      case 'h':
        return `${'#'.repeat(Math.min(6, b.level))} ${inlineMd(b.c, o)}`
      case 'quote':
        return prefixLines(blocksMd(b.c, o).join('\n\n'), '> ')
      case 'pre': {
        const fence = b.v.includes('```') ? '~~~' : '```'
        return `${fence}\n${b.v}\n${fence}`
      }
      case 'list':
        return listMd(b, o, '').join('\n')
      case 'table': {
        const cell = (c: Inline[]) => inlineMd(c, o).replace(/\|/g, '\\|').replace(/\n/g, ' ').trim()
        const rows = b.rows.map((r) => `| ${r.map((x) => cell(x.c)).join(' | ')} |`)
        const cols = Math.max(...b.rows.map((r) => r.length))
        const sep = `| ${Array.from({ length: cols }, () => '---').join(' | ')} |`
        // Markdown wajib punya baris judul: pakai baris pertama.
        return [rows[0], sep, ...rows.slice(1)].join('\n')
      }
    }
  })
}

function listMd(b: Extract<Block, { t: 'list' }>, o: ExportOpts, indent: string): string[] {
  const lines: string[] = []
  b.items.forEach((it, k) => {
    const mark = b.ordered ? `${k + 1}.` : '-'
    lines.push(`${indent}${mark} ${inlineMd(it.c, o).replace(/\n/g, '\n' + indent + ' '.repeat(mark.length + 1))}`)
    if (it.sub?.t === 'list') lines.push(...listMd(it.sub, o, indent + ' '.repeat(mark.length + 1)))
    else if (it.sub) lines.push(...blocksMd([it.sub], o).map((l) => prefixLines(l, indent + '   ')))
  })
  return lines
}

// ---------- HTML ----------

const h = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function inlineHtml(c: Inline[], o: ExportOpts): string {
  return c
    .map((n) => {
      switch (n.t) {
        case 'text':
          return h(n.v)
        case 'br':
          return '<br>'
        case 'b':
          return `<strong>${inlineHtml(n.c, o)}</strong>`
        case 'i':
          return `<em>${inlineHtml(n.c, o)}</em>`
        case 'cite':
          return `<cite>${inlineHtml(n.c, o)}</cite>`
        case 'u':
          return `<u>${inlineHtml(n.c, o)}</u>`
        case 's':
          return `<del>${inlineHtml(n.c, o)}</del>`
        case 'sup':
          return `<sup>${inlineHtml(n.c, o)}</sup>`
        case 'sub':
          return `<sub>${inlineHtml(n.c, o)}</sub>`
        case 'code':
          return `<code>${h(n.v)}</code>`
        case 'link':
          return SAFE_URL.test(n.href) ? `<a href="${h(n.href)}">${inlineHtml(n.c, o) || h(n.href)}</a>` : inlineHtml(n.c, o)
        case 'img':
          return SAFE_URL.test(n.src) ? `<img src="${h(n.src)}" alt="${h(n.alt)}">` : h(n.alt || n.src)
        case 'issue':
          return o.issueUrl ? `<a href="${h(o.issueUrl(n.id))}">#${n.id}</a>` : `#${n.id}`
      }
    })
    .join('')
}

function blocksHtml(blocks: Block[], o: ExportOpts): string {
  return blocks
    .map((b) => {
      switch (b.t) {
        case 'p':
          return `<p>${inlineHtml(b.c, o)}</p>`
        case 'h': {
          const l = Math.min(6, Math.max(1, b.level))
          return `<h${l}>${inlineHtml(b.c, o)}</h${l}>`
        }
        case 'quote':
          return `<blockquote>${blocksHtml(b.c, o)}</blockquote>`
        case 'pre':
          return `<pre><code>${h(b.v)}</code></pre>`
        case 'list': {
          const tag = b.ordered ? 'ol' : 'ul'
          return `<${tag}>${b.items.map((it) => `<li>${inlineHtml(it.c, o)}${it.sub ? blocksHtml([it.sub], o) : ''}</li>`).join('')}</${tag}>`
        }
        case 'table':
          return `<table border="1" cellpadding="4" cellspacing="0" style="border-collapse:collapse">${b.rows
            .map((r) => `<tr>${r.map((x) => (x.head ? `<th>${inlineHtml(x.c, o)}</th>` : `<td>${inlineHtml(x.c, o)}</td>`)).join('')}</tr>`)
            .join('')}</table>`
      }
    })
    .join('\n')
}

// ---------- API ----------

export function exportTextile(src: string, format: ExportFormat, o: ExportOpts = {}): string {
  const title = o.title?.trim() ?? ''
  if (format === 'textile') return [title && `h1. ${title}`, src.trim()].filter(Boolean).join('\n\n')
  const blocks = parseTextile(src)
  if (format === 'html') return [title && `<h1>${h(title)}</h1>`, blocksHtml(blocks, o)].filter(Boolean).join('\n')
  if (format === 'markdown') return [title && `# ${mdEsc(title)}`, ...blocksMd(blocks, o)].filter(Boolean).join('\n\n')
  const m = format === 'whatsapp' ? WA : PLAIN
  return [title && m.h(title, 1), ...blocksText(blocks, m)].filter(Boolean).join('\n\n')
}
