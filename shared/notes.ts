// Catatan pribadi (menu Catatan). Disimpan terenkripsi di main process; aturan di sini dipakai main dan renderer.

export interface Note {
  id: string
  title: string
  body: string
  pinned: boolean
  // Diarsipkan: disembunyikan dari daftar utama dan tidak dihitung di badge menu.
  archived: boolean
  // Dikunci: isi hanya bisa dibuka dengan master password vault.
  locked: boolean
  // Hanya di hasil list(): catatan terkunci saat vault tertutup, isinya tidak dikirim (body kosong). Tidak disimpan.
  sealed?: boolean
  createdAt: string
  updatedAt: string
}

export const MAX_NOTES = 2000
export const MAX_TITLE = 200
export const MAX_BODY = 200_000

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/

const isIso = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v))
// Dinormalkan ke ISO UTC agar bisa dibandingkan sebagai string.
const iso = (v: string) => new Date(v).toISOString()

// Membersihkan satu catatan dari renderer/berkas. null bila tidak valid (id rusak).
export function sanitizeNote(raw: unknown, now = new Date().toISOString()): Note | null {
  if (!raw || typeof raw !== 'object') return null
  const n = raw as Partial<Record<keyof Note, unknown>>
  if (typeof n.id !== 'string' || !ID_RE.test(n.id)) return null
  const createdAt = isIso(n.createdAt) ? iso(n.createdAt) : now
  return {
    id: n.id,
    title: typeof n.title === 'string' ? n.title.replace(/[\r\n]+/g, ' ').slice(0, MAX_TITLE) : '',
    body: typeof n.body === 'string' ? n.body.slice(0, MAX_BODY) : '',
    pinned: n.pinned === true,
    archived: n.archived === true,
    locked: n.locked === true,
    createdAt,
    updatedAt: isIso(n.updatedAt) ? iso(n.updatedAt) : createdAt
  }
}

// Disematkan dulu, lalu yang terakhir diubah.
export function sortNotes(notes: Note[]): Note[] {
  return [...notes].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
}

// Markup Textile dibuang untuk judul/cuplikan di daftar (h2. Judul -> Judul, *tebal* -> tebal, "teks":url -> teks).
export function plainLine(line: string): string {
  return line
    .replace(/<\/?(pre|code)[^>]*>/gi, '')
    .replace(/^\s*(h[1-6]|bq|p)(\([^)]*\))?\.\s+/, '')
    .replace(/^\s*[*#]+\s+/, '')
    .replace(/^\s*\|/, '')
    .replace(/\s*\|\s*$/, '')
    .replace(/\s*\|(_\.)?\s*/g, ' · ')
    .replace(/^_\.\s*/, '')
    .replace(/"([^"]+)":\S+/g, '$1')
    .replace(/!([^!\s][^!]*)!/g, '')
    .replace(/(^|[\s(])([*_+@])(?=\S)(.+?\S)\2(?=$|[\s.,;:!?)])/g, '$1$3')
    .trim()
}

const plainLines = (body: string) => body.split('\n').map(plainLine).filter(Boolean)

// Judul tampilan: judul, atau baris pertama isi bila judul kosong.
export function noteTitle(n: Pick<Note, 'title' | 'body'>): string {
  const t = n.title.trim()
  if (t) return t
  const first = plainLines(n.body)[0]
  return first ? first.slice(0, 80) : 'Tanpa judul'
}

// Cuplikan isi untuk daftar (tanpa baris yang dipakai sebagai judul).
export function noteSnippet(n: Pick<Note, 'title' | 'body'>, max = 120): string {
  const lines = plainLines(n.body)
  const rest = n.title.trim() ? lines : lines.slice(1)
  const s = rest.join(' · ')
  return s.length > max ? s.slice(0, max - 1) + '…' : s
}

// Pencarian: semua kata harus ada di judul atau isi (tidak peka huruf besar/kecil).
export function matchNote(n: Pick<Note, 'title' | 'body'>, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const hay = `${n.title}\n${n.body}`.toLowerCase()
  return words.every((w) => hay.includes(w))
}
