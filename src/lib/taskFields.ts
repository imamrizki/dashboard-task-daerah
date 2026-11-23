// Custom field yang ditampilkan/diedit di jendela task, berurutan seperti di Redmine.
// Field lain (Poin Support/Analyst/QA, Role, Mitra Fee Based, dst.) sengaja disembunyikan; semuanya tetap bisa dibuka lewat "Buka di Redmine".
const KEY_FIELDS = [
  'requestor',
  'request date',
  'request via',
  'v-tax product',
  'poin',
  'follow up by',
  'assignment date',
  'kategori task',
  'task character',
  'test-failed cycle',
  'tanggal deploy',
  'jam deploy'
]

const rank = (name: string) => KEY_FIELDS.indexOf(name.trim().toLowerCase())

export function keyFields<T extends { name: string }>(fields: T[]): T[] {
  return fields.filter((f) => rank(f.name) >= 0).sort((a, b) => rank(a.name) - rank(b.name))
}

// "2026-11-19" -> "19/11/2026" (format tanggal Redmine); nilai lain dikembalikan apa adanya.
export function fmtDay(v: string | null): string {
  const m = v?.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : (v ?? '')
}
