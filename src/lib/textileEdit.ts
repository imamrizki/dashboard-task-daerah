// Operasi teks untuk toolbar editor Textile (murni, diuji di textileEdit.test.ts).

export interface Edit {
  value: string
  selStart: number
  selEnd: number
}

// Membungkus teks terpilih dengan penanda (mis. *tebal*); tanpa pilihan, contoh teks disisipkan lalu dipilih.
export function wrapSelection(v: string, a: number, b: number, before: string, after: string, sample: string): Edit {
  const sel = v.slice(a, b) || sample
  // Spasi di tepi pilihan dibiarkan di luar penanda (Textile tidak mengenali "* tebal *").
  const lead = /^\s*/.exec(sel)![0]
  const trail = /\s*$/.exec(sel)![0]
  const core = sel.slice(lead.length, sel.length - trail.length) || sample
  const value = v.slice(0, a) + lead + before + core + after + trail + v.slice(b)
  const s = a + lead.length + before.length
  return { value, selStart: s, selEnd: s + core.length }
}

// Menambah awalan baris (h1., *, #, bq.) ke setiap baris yang terpilih; heading hanya ke baris pertama.
export function prefixLines(v: string, a: number, b: number, prefix: string, block = false): Edit {
  const start = v.lastIndexOf('\n', a - 1) + 1
  const endIdx = v.indexOf('\n', b > a && v[b - 1] === '\n' ? b - 1 : b)
  const end = endIdx === -1 ? v.length : endIdx
  const lines = v.slice(start, end).split('\n')
  const strip = (l: string) => l.replace(/^(h[1-6]\.\s+|bq\.\s+|[*#]+\s+)/, '')
  const body = lines.map((l, i) => (block && i > 0 ? l : prefix + strip(l))).join('\n')
  // Judul dan kutipan (block) harus berdiri sendiri: dipisah baris kosong dari teks di sekitarnya.
  const pre = block && start > 0 && !v.slice(0, start).endsWith('\n\n') ? '\n' : ''
  const post = block && end < v.length && !v.slice(end).startsWith('\n\n') ? '\n' : ''
  const value = v.slice(0, start) + pre + body + post + v.slice(end)
  return { value, selStart: start + pre.length + prefix.length, selEnd: start + pre.length + body.length }
}

export function insertBlock(v: string, a: number, b: number, open: string, close: string, sample: string): Edit {
  const sel = v.slice(a, b) || sample
  const pre = a > 0 && v[a - 1] !== '\n' ? '\n\n' : a > 1 && v[a - 2] !== '\n' ? '\n' : ''
  const post = b < v.length && v[b] !== '\n' ? '\n\n' : ''
  const value = v.slice(0, a) + pre + open + sel + close + post + v.slice(b)
  const s = a + pre.length + open.length
  return { value, selStart: s, selEnd: s + sel.length }
}
