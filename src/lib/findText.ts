// Cari teks di editor (tidak peka huruf besar/kecil). Dipakai bilah Cari di TextileEditor.

export const MAX_MATCHES = 5000

// Posisi awal setiap kemunculan (tidak tumpang-tindih).
export function findAll(text: string, query: string): number[] {
  if (!query) return []
  const hay = text.toLowerCase()
  const q = query.toLowerCase()
  const out: number[] = []
  for (let i = hay.indexOf(q); i !== -1 && out.length < MAX_MATCHES; i = hay.indexOf(q, i + q.length)) out.push(i)
  return out
}

export interface Segment {
  text: string
  // indeks kemunculan; undefined = teks biasa
  match?: number
}

// Potongan teks untuk lapisan sorotan di belakang textarea.
export function segments(text: string, starts: number[], len: number): Segment[] {
  const out: Segment[] = []
  let pos = 0
  starts.forEach((s, i) => {
    if (s > pos) out.push({ text: text.slice(pos, s) })
    out.push({ text: text.slice(s, s + len), match: i })
    pos = s + len
  })
  if (pos < text.length) out.push({ text: text.slice(pos) })
  return out
}

// Indeks berikutnya/sebelumnya secara melingkar.
export const step = (cur: number, total: number, dir: 1 | -1): number => (total === 0 ? 0 : (cur + dir + total) % total)
