import type { ServerItem } from '../../shared/types'

const HEADER = ['No', 'Produk', 'Kota_Kabupaten', 'Kode_Area', 'Versi', 'Server', 'AM', 'PIC', 'No_HP', 'SSH_IP', 'SSH_Port', 'DB_IP', 'DB_Port']

// Mencegah "formula injection" saat dibuka di Excel: sel yang diawali = @ atau +/- non-angka diberi apostrof.
// Nomor telepon seperti "+62 812" dan "0812-..." tidak berubah.
function guardFormula(s: string): string {
  return /^(?:[=@]|[+-](?!\s*\d))/.test(s) ? `'${s}` : s
}

export function csvCell(v: string | number): string {
  const s = guardFormula(String(v))
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

// Urutan baris mengikuti urutan grup di layar (per produk).
export function toCsv(groups: [string, ServerItem[]][]): string {
  const lines = [HEADER.join(',')]
  let no = 1
  for (const [, items] of groups) {
    for (const i of items) {
      lines.push(
        [
          no++,
          i.produk,
          i.kota_kabupaten,
          i.kode_area,
          i.versi,
          i.server,
          i.am,
          i.nama,
          i.no_hp,
          i.ssh?.host ?? '',
          i.ssh?.port ?? '',
          i.db?.host ?? '',
          i.db?.port ?? ''
        ]
          .map(csvCell)
          .join(',')
      )
    }
  }
  return lines.join('\r\n') + '\r\n'
}
