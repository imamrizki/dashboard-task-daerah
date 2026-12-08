// Bantuan lampiran yang ditempel/diseret ke editor catatan: nama berkas unik, sintaks Textile, dan posisi sisipan.
import type { Edit } from './textileEdit'

const pad = (n: number) => String(n).padStart(2, '0')

const EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp'
}

// Nama aman untuk Textile dan Redmine: tanpa spasi, tanda seru, kutip, atau pemisah folder.
export function safeName(name: string): string {
  const clean = name
    .normalize('NFKD')
    .replace(/[^\w.\-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_.]+|_+$/g, '')
  return clean.slice(-120) || 'berkas'
}

// Gambar tempelan dari clipboard selalu bernama "image.png"; diganti nama bertanggal agar mudah dikenali dan tidak bentrok.
export function attachName(file: { name: string; type: string }, taken: ReadonlySet<string>, now: Date): string {
  const pasted = !file.name || /^image\.\w+$/i.test(file.name)
  const ext = EXT[file.type] ?? (file.name.match(/\.(\w+)$/)?.[1] ?? 'bin').toLowerCase()
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  const base = pasted ? `gambar-${stamp}.${ext}` : safeName(file.name)
  const dot = base.lastIndexOf('.')
  const [stem, tail] = dot > 0 ? [base.slice(0, dot), base.slice(dot)] : [base, '']
  let name = base
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${stem}-${n}${tail}`
  return name
}

export const isImageType = (type: string) => /^image\/(png|jpe?g|gif|webp|bmp)$/i.test(type)

export const snippetFor = (name: string, image: boolean) => (image ? `!${name}!` : `attachment:${name}`)

// Sisipan diletakkan di baris sendiri agar gambar tampil sebagai blok.
export function insertOwnLine(value: string, a: number, b: number, text: string): Edit {
  const before = value.slice(0, a)
  const after = value.slice(b)
  const pre = before === '' || before.endsWith('\n') ? '' : '\n'
  const post = after.startsWith('\n') ? '' : '\n'
  const ins = pre + text + post
  const pos = a + ins.length
  return { value: before + ins + after, selStart: pos, selEnd: pos }
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const refRe = (name: string) => `(?:!${escapeRe(name)}!|attachment:"?${escapeRe(name)}"?)`

export function mentions(text: string, name: string): boolean {
  return new RegExp(refRe(name), 'i').test(text)
}

// Menghapus rujukan lampiran; bila rujukan berdiri di barisnya sendiri, barisnya ikut hilang.
export function dropMention(text: string, name: string): string {
  const r = refRe(name)
  return text.replace(new RegExp(`(^|\\n)${r}(?=\\n|$)\\n?`, 'gi'), '$1').replace(new RegExp(r, 'gi'), '')
}
