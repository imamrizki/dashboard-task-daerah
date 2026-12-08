import { describe, expect, it } from 'vitest'
import { attachName, dropMention, insertOwnLine, mentions, safeName } from './attachPaste'

const now = new Date(2026, 11, 8, 13, 5, 9)

describe('attachPaste', () => {
  it('gambar tempelan diberi nama bertanggal, unik', () => {
    expect(attachName({ name: 'image.png', type: 'image/png' }, new Set(), now)).toBe('gambar-20261208-130509.png')
    expect(attachName({ name: 'image.png', type: 'image/png' }, new Set(['gambar-20261208-130509.png']), now)).toBe('gambar-20261208-130509-2.png')
  })
  it('berkas seretan memakai nama asli yang dibersihkan', () => {
    expect(attachName({ name: 'Bukti Bayar (1)!.JPG', type: 'image/jpeg' }, new Set(), now)).toBe('Bukti_Bayar_1_.JPG')
    expect(attachName({ name: 'log.txt', type: 'text/plain' }, new Set(['log.txt']), now)).toBe('log-2.txt')
    expect(safeName('../../a b.png')).toBe('a_b.png')
  })
  it('sisipan di baris sendiri', () => {
    expect(insertOwnLine('abc', 3, 3, '!x.png!').value).toBe('abc\n!x.png!\n')
    expect(insertOwnLine('', 0, 0, '!x.png!').value).toBe('!x.png!\n')
    expect(insertOwnLine('a\nb', 2, 2, '!x.png!').value).toBe('a\n!x.png!\nb')
  })
  it('mengenali dan menghapus rujukan', () => {
    expect(mentions('lihat\n!x.png!', 'x.png')).toBe(true)
    expect(mentions('lihat attachment:log.txt', 'log.txt')).toBe(true)
    expect(mentions('!xxpng!', 'x.png')).toBe(false)
    expect(dropMention('lihat\n!x.png!\nlagi', 'x.png')).toBe('lihat\nlagi')
  })
})
