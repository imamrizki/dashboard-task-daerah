import { describe, expect, it } from 'vitest'
import { matchNote, plainLine, noteSnippet, noteTitle, sanitizeNote, sortNotes, type Note } from './notes'

const n = (id: string, p: Partial<Note> = {}): Note => ({
  id,
  title: '',
  body: '',
  pinned: false,
  archived: false,
  locked: false,
  createdAt: '2026-11-30T01:00:00.000Z',
  updatedAt: '2026-11-30T01:00:00.000Z',
  ...p
})

describe('catatan', () => {
  it('sanitize menolak id rusak dan merapikan isian', () => {
    expect(sanitizeNote({ id: '../x' })).toBeNull()
    expect(sanitizeNote(null)).toBeNull()
    const s = sanitizeNote({ id: 'a1', title: 'Baris\nsatu', body: 5, pinned: 'ya', createdAt: 'bukan tanggal' }, '2026-11-30T00:00:00.000Z')
    expect(s).toEqual({
      id: 'a1',
      title: 'Baris satu',
      body: '',
      pinned: false,
      archived: false,
      locked: false,
      createdAt: '2026-11-30T00:00:00.000Z',
      updatedAt: '2026-11-30T00:00:00.000Z'
    })
  })

  it('status arsip dibaca dari berkas; catatan lama tanpa field arsip dianggap aktif', () => {
    expect(sanitizeNote({ id: 'a', archived: true })!.archived).toBe(true)
    expect(sanitizeNote({ id: 'a' })!.archived).toBe(false)
    expect(sanitizeNote({ id: 'a', updatedAt: '2026-11-30T08:00:00+07:00' })!.updatedAt).toBe('2026-11-30T01:00:00.000Z')
  })

  it('urutan: disematkan dulu, lalu terbaru diubah', () => {
    const list = sortNotes([n('a', { updatedAt: '2026-11-30T03:00:00Z' }), n('b', { pinned: true }), n('c', { updatedAt: '2026-11-30T05:00:00Z' })])
    expect(list.map((x) => x.id)).toEqual(['b', 'c', 'a'])
  })

  it('judul dan cuplikan memakai baris pertama isi bila judul kosong', () => {
    expect(noteTitle(n('a', { body: '\n  Ide pertama \nlanjutan' }))).toBe('Ide pertama')
    expect(noteSnippet(n('a', { body: '\n  Ide pertama \nlanjutan\nlagi' }))).toBe('lanjutan · lagi')
    expect(noteTitle(n('a'))).toBe('Tanpa judul')
    expect(noteSnippet(n('a', { title: 'T', body: 'isi' }))).toBe('isi')
  })

  it('pencarian semua kata, tidak peka huruf besar', () => {
    const x = n('a', { title: 'Server Bekasi', body: 'IP 10.0.0.5 untuk SSH' })
    expect(matchNote(x, 'bekasi ssh')).toBe(true)
    expect(matchNote(x, 'bekasi ftp')).toBe(false)
    expect(matchNote(x, '  ')).toBe(true)
  })

  it('markup Textile dibuang untuk judul dan cuplikan daftar', () => {
    expect(plainLine('h2. Rencana *minggu* ini')).toBe('Rencana minggu ini')
    expect(plainLine('* butir _miring_ dan @kode@')).toBe('butir miring dan kode')
    expect(plainLine('bq. "Redmine":https://redmine.local/issues/1 penting')).toBe('Redmine penting')
    expect(plainLine('<pre>')).toBe('')
    expect(plainLine('|_. Server |_. IP |')).toBe('Server · IP')
    expect(plainLine('tanggal 2026-11-30 - 2026-12-01')).toBe('tanggal 2026-11-30 - 2026-12-01')
    const x = n('a', { body: ['h1. Deploy Bekasi', '', '# cek *service*', '# restart'].join('\n') })
    expect(noteTitle(x)).toBe('Deploy Bekasi')
    expect(noteSnippet(x)).toBe('cek service · restart')
  })
})
