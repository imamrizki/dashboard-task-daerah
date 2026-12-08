// Penyimpanan catatan pribadi. Terenkripsi DPAPI karena catatan bisa berisi info sensitif (IP, akun, dsb.).
import { MAX_NOTES, sanitizeNote, sortNotes, type Note } from '../../shared/notes'
import { AppError } from './errors'
import { readEncrypted, writeEncrypted } from './storage'
import * as V from './vaultService'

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

const vaultOpen = () => V.state().unlocked

function requireVault(): void {
  if (!vaultOpen()) throw new AppError('VAULT_LOCKED', 'Catatan terkunci. Buka vault dengan master password dulu.')
}

// Isi catatan terkunci hanya dikirim ke renderer selama vault terbuka.
export function list(): Note[] {
  const open = vaultOpen()
  return sortNotes(load()).map((n) => (n.locked && !open ? { ...n, body: '', sealed: true } : n))
}

// Tambah atau ganti catatan (berdasarkan id). updatedAt dari renderer (hanya berubah saat judul/isi diedit), tidak boleh di masa depan.
export function save(input: unknown): Note {
  const now = new Date().toISOString()
  const n = sanitizeNote(input, now)
  if (!n) throw new AppError('INVALID', 'Catatan tidak valid.')
  const notes = load()
  const old = notes.find((x) => x.id === n.id)
  if (!old && notes.length >= MAX_NOTES) throw new AppError('INVALID', `Maksimal ${MAX_NOTES} catatan.`)
  // Mengunci/membuka kunci butuh vault terbuka.
  if (n.locked !== (old?.locked ?? false)) requireVault()
  let next: Note
  // Renderer tidak punya isi catatan terkunci bila vault tertutup, atau bila salinannya masih tersegel
  // (mis. disimpan tepat setelah vault dibuka): hanya sematan/arsip yang boleh berubah, isi lama dipertahankan.
  const sealedInput = (input as { sealed?: unknown } | null)?.sealed === true
  if (old?.locked && (!vaultOpen() || sealedInput)) {
    next = { ...old, pinned: n.pinned, archived: n.archived }
  } else {
    if (old?.locked) V.touch() // menyunting catatan terkunci = aktivitas vault (menunda auto-lock)
    next = { ...n, createdAt: old?.createdAt ?? n.createdAt, updatedAt: n.updatedAt > now ? now : n.updatedAt }
  }
  persist(old ? notes.map((x) => (x.id === n.id ? next : x)) : [...notes, next])
  return next.locked && !vaultOpen() ? { ...next, body: '', sealed: true } : next
}

export function remove(id: unknown): true {
  const notes = load()
  if (notes.find((x) => x.id === String(id))?.locked) requireVault()
  persist(notes.filter((x) => x.id !== String(id)))
  return true
}
