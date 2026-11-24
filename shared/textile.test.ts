import { describe, expect, it } from 'vitest'
import { parseInline, parseTextile } from './textile'

describe('textile inline', () => {
  it('frasa dasar', () => {
    expect(parseInline('a *tebal* _miring_ +garis+ -coret- @kode@ ??cite??')).toEqual([
      { t: 'text', v: 'a ' },
      { t: 'b', c: [{ t: 'text', v: 'tebal' }] },
      { t: 'text', v: ' ' },
      { t: 'i', c: [{ t: 'text', v: 'miring' }] },
      { t: 'text', v: ' ' },
      { t: 'u', c: [{ t: 'text', v: 'garis' }] },
      { t: 'text', v: ' ' },
      { t: 's', c: [{ t: 'text', v: 'coret' }] },
      { t: 'text', v: ' ' },
      { t: 'code', v: 'kode' },
      { t: 'text', v: ' ' },
      { t: 'cite', c: [{ t: 'text', v: 'cite' }] }
    ])
  })

  it('tidak salah membaca tanda di tengah kata, tanggal, atau rentang', () => {
    for (const s of ['simpatda_rek_tabel', '2026-11-24', 'a - b - c', '5*3*2', 'class-lapor.php:897', 'CPM_ATR_REKENING[0]'])
      expect(parseInline(s)).toEqual([{ t: 'text', v: s }])
  })

  it('tautan, URL polos, rujukan task, gambar, dan baris baru', () => {
    expect(parseInline('Lihat "dokumen":https://x.id/a, juga https://pdl.v-tax.id/main.php.')).toEqual([
      { t: 'text', v: 'Lihat ' },
      { t: 'link', href: 'https://x.id/a', c: [{ t: 'text', v: 'dokumen' }] },
      { t: 'text', v: ', juga ' },
      { t: 'link', href: 'https://pdl.v-tax.id/main.php', c: [{ t: 'text', v: 'https://pdl.v-tax.id/main.php' }] },
      { t: 'text', v: '.' }
    ])
    expect(parseInline('lihat #145553\n!YusronBertanya.jpeg!')).toEqual([
      { t: 'text', v: 'lihat ' },
      { t: 'issue', id: 145553 },
      { t: 'br' },
      { t: 'img', src: 'YusronBertanya.jpeg', alt: 'YusronBertanya.jpeg' }
    ])
    // URL dengan garis bawah tidak dipecah penanda miring.
    expect(parseInline('https://a.id/x_y_z')).toEqual([{ t: 'link', href: 'https://a.id/x_y_z', c: [{ t: 'text', v: 'https://a.id/x_y_z' }] }])
    // Frasa bersarang.
    expect(parseInline('*tebal _miring_*')).toEqual([
      {
        t: 'b',
        c: [
          { t: 'text', v: 'tebal ' },
          { t: 'i', c: [{ t: 'text', v: 'miring' }] }
        ]
      }
    ])
  })
})

describe('textile blok', () => {
  it('judul, paragraf, daftar bertingkat, tabel, kutipan, dan pre', () => {
    const src = [
      'h3. Penyebab',
      '',
      'Rekening dibaca dari *simpatda_rek*.',
      'Baris kedua.',
      '',
      '* satu',
      '** satu-a',
      '* dua',
      '',
      '# langkah 1',
      '# langkah 2',
      '',
      '|_. Kolom |_. Nilai |',
      '| a | 1 |',
      '',
      '> dikutip',
      '> lanjut',
      '',
      '<pre><code class="sql">',
      'SELECT *  FROM t WHERE a = 1',
      '</code></pre>'
    ].join('\r\n')
    const b = parseTextile(src)
    expect(b.map((x) => x.t)).toEqual(['h', 'p', 'list', 'list', 'table', 'quote', 'pre'])
    expect(b[0]).toEqual({ t: 'h', level: 3, c: [{ t: 'text', v: 'Penyebab' }] })
    expect(b[1]).toEqual({
      t: 'p',
      c: [
        { t: 'text', v: 'Rekening dibaca dari ' },
        { t: 'b', c: [{ t: 'text', v: 'simpatda_rek' }] },
        { t: 'text', v: '.' },
        { t: 'br' },
        { t: 'text', v: 'Baris kedua.' }
      ]
    })
    const ul = b[2] as Extract<(typeof b)[number], { t: 'list' }>
    expect(ul.ordered).toBe(false)
    expect(ul.items.map((x) => x.c)).toEqual([[{ t: 'text', v: 'satu' }], [{ t: 'text', v: 'dua' }]])
    expect(ul.items[0]!.sub).toMatchObject({ t: 'list', items: [{ c: [{ t: 'text', v: 'satu-a' }] }] })
    expect((b[3] as { ordered: boolean }).ordered).toBe(true)
    expect(b[4]).toMatchObject({
      t: 'table',
      rows: [
        [{ head: true }, { head: true }],
        [{ head: false }, { head: false }]
      ]
    })
    expect(b[5]).toEqual({ t: 'quote', c: [{ t: 'p', c: [{ t: 'text', v: 'dikutip' }, { t: 'br' }, { t: 'text', v: 'lanjut' }] }] })
    expect(b[6]).toEqual({ t: 'pre', v: 'SELECT *  FROM t WHERE a = 1' })
  })

  it('daftar langsung sesudah teks tanpa baris kosong', () => {
    expect(parseTextile('Langkah:\n* a\n* b').map((x) => x.t)).toEqual(['p', 'list'])
  })

  it('bq. dan p.', () => {
    expect(parseTextile('bq. kutipan')).toEqual([{ t: 'quote', c: [{ t: 'p', c: [{ t: 'text', v: 'kutipan' }] }] }])
    expect(parseTextile('p. teks')).toEqual([{ t: 'p', c: [{ t: 'text', v: 'teks' }] }])
  })
})
