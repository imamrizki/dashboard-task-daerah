// Penyimpanan catatan pribadi. Terenkripsi DPAPI karena catatan bisa berisi info sensitif (IP, akun, dsb.).
import { MAX_NOTES, sanitizeNote, sortNotes, type Note } from '../../shared/notes'
import { AppError } from './errors'
import { readEncrypted, writeEncrypted } from './storage'

const FILE = 'notes.bin'

let cache: Note[] | null = null

function load(): Note[] {
  if (cache) return cache
  const raw = readEncrypted<unknown[]>(FILE)
  cache = Array.isArray(raw) ? raw.map((n) => sanitizeNote(n)).filter((n): n is Note => n !== null) : []
  return cache
}

function persist(notes: Note[]): void {
  writeEncrypted(FILE, notes)
  cache = notes
}

export function list(): Note[] {
  return sortNotes(load())
}

// Tambah atau ganti catatan (berdasarkan id). updatedAt dari renderer (hanya berubah saat judul/isi diedit), tidak boleh di masa depan.
export function save(input: unknown): Note {
  const now = new Date().toISOString()
  const n = sanitizeNote(input, now)
  if (!n) throw new AppError('INVALID', 'Catatan tidak valid.')
  const notes = load()
  const old = notes.find((x) => x.id === n.id)
  if (!old && notes.length >= MAX_NOTES) throw new AppError('INVALID', `Maksimal ${MAX_NOTES} catatan.`)
  const next: Note = { ...n, createdAt: old?.createdAt ?? n.createdAt, updatedAt: n.updatedAt > now ? now : n.updatedAt }
  persist(old ? notes.map((x) => (x.id === n.id ? next : x)) : [...notes, next])
  return next
}

export function remove(id: unknown): true {
  const notes = load()
  persist(notes.filter((x) => x.id !== String(id)))
  return true
}
