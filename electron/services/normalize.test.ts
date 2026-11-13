import { describe, expect, it } from 'vitest'
import { maskSecrets, normalizeItems, parseHost } from './normalize'

describe('maskSecrets', () => {
  it('mask nilai password tapi mempertahankan label dan baris lain', () => {
    const r = maskSecrets('-- TV --\nID : 123\nPASS : rahasia123')
    expect(r.text).toBe('-- TV --\nID : 123\nPASS : ••••••')
    expect(r.masked).toBe(1)
  })

  it('mendukung variasi penulisan', () => {
    expect(maskSecrets('Password SSH: abc').text).toBe('Password SSH: ••••••')
    expect(maskSecrets('pwd=abc').text).toBe('pwd=••••••')
    expect(maskSecrets('Kata sandi : abc').text).toBe('Kata sandi : ••••••')
  })

  it('mask password di dalam URL', () => {
    expect(maskSecrets('mysql://root:s3cret@10.0.0.1/db').text).toBe('mysql://root:••••••@10.0.0.1/db')
  })

  it('tidak mengubah teks tanpa kredensial', () => {
    const t = 'IP : 10.1.1.1\nPORT : 22\nhttps://example.com/reset-password'
    expect(maskSecrets(t)).toEqual({ text: t, masked: 0 })
  })
})

describe('parseHost', () => {
  it('membaca IP dan PORT', () => {
    expect(parseHost('IP : 10.50.70.78\nPORT : 40122', 22)).toEqual({ host: '10.50.70.78', port: 40122 })
  })
  it('memakai port default bila PORT tidak ada', () => {
    expect(parseHost('IP : 10.0.0.1', 22)).toEqual({ host: '10.0.0.1', port: 22 })
  })
  it('menolak host/port tidak valid atau kosong', () => {
    expect(parseHost('', 22)).toBeNull()
    expect(parseHost('IP : -bad', 22)).toBeNull()
    expect(parseHost('IP : 10.0.0.1 PORT : 99999', 22)).toBeNull()
  })
})

describe('normalizeItems', () => {
  const base = { kota_kabupaten: 'KAB. X', kode_area: '1234', produk: 'PBB-P2' }

  it('menormalkan null/angka, parsing host dari teks asli, dan mask di hasil', () => {
    const [item] = normalizeItems([
      {
        ...base,
        versi: null,
        git_flow: 2,
        ip_port_ssh_akses_tv_production: 'IP : 10.0.0.5\r\nPORT : 2222\r\nUSER : u\r\nPASS : zzz',
        ip_port_db_production: 'IP : localhost PORT : 3306'
      }
    ])
    expect(item.versi).toBe('')
    expect(item.git_flow).toBe('2')
    expect(item.ssh).toEqual({ host: '10.0.0.5', port: 2222 })
    expect(item.hostId).toBe('10.0.0.5:2222')
    expect(item.db).toEqual({ host: 'localhost', port: 3306 })
    expect(item.ip_port_ssh_akses_tv_production).toContain('PASS : ••••••')
    expect(item.ip_port_ssh_akses_tv_production).not.toContain('zzz')
    expect(item.ip_port_ssh_akses_tv_production).not.toContain('\r')
    expect(item.maskedFields).toBe(1)
  })

  it('id unik untuk duplikat dan item non-objek dilewati', () => {
    const items = normalizeItems([base, base, 'x', null, [], { ...base, produk: 'BPHTB' }])
    expect(items.map((i) => i.id)).toEqual(['1234|PBB-P2|KAB. X', '1234|PBB-P2|KAB. X#2', '1234|BPHTB|KAB. X'])
  })

  it('field yang tidak ada menjadi string kosong dan ssh null', () => {
    const [item] = normalizeItems([base])
    expect(item.nama).toBe('')
    expect(item.ssh).toBeNull()
    expect(item.hostId).toBeNull()
  })
})
