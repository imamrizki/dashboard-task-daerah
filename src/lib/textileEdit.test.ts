import { describe, expect, it } from 'vitest'
import { parseTextile } from '../../shared/textile'
import { insertBlock, prefixLines, wrapSelection } from './textileEdit'

describe('toolbar editor Textile', () => {
  it('membungkus pilihan; spasi tepi tetap di luar penanda', () => {
    expect(wrapSelection('halo dunia', 5, 10, '*', '*', 'x')).toEqual({ value: 'halo *dunia*', selStart: 6, selEnd: 11 })
    expect(wrapSelection('a b ', 1, 4, '_', '_', 'x').value).toBe('a _b_ ')
    // Tanpa pilihan: contoh teks disisipkan dan dipilih.
    expect(wrapSelection('ab', 1, 1, '@', '@', 'kode')).toEqual({ value: 'a@kode@b', selStart: 2, selEnd: 6 })
  })

  it('awalan baris untuk daftar dan judul', () => {
    const v = 'satu\ndua\ntiga'
    expect(prefixLines(v, 0, 8, '* ').value).toBe('* satu\n* dua\ntiga')
    // Mengganti awalan lama, bukan menumpuk.
    expect(prefixLines('* satu', 0, 6, '# ').value).toBe('# satu')
    // Judul di tengah teks dipisah baris kosong agar dikenali Textile.
    const h = prefixLines('awal\nJudul\nakhir', 6, 6, 'h3. ', true)
    expect(h.value).toBe('awal\n\nh3. Judul\n\nakhir')
    expect(parseTextile(h.value).map((b) => b.t)).toEqual(['p', 'h', 'p'])
  })

  it('blok pre di baris sendiri', () => {
    expect(insertBlock('teks', 4, 4, '<pre>\n', '\n</pre>', 'kode').value).toBe('teks\n\n<pre>\nkode\n</pre>')
    expect(parseTextile('teks\n\n<pre>\nkode\n</pre>')).toEqual([
      { t: 'p', c: [{ t: 'text', v: 'teks' }] },
      { t: 'pre', v: 'kode' }
    ])
  })
})
