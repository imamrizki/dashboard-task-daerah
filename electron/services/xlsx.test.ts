import { inflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { buildReport } from '../../shared/slaReport'
import { DEFAULT_REDMINE_SETTINGS, type RmIssue } from '../../shared/types'
import { reportWorkbook } from './slaReportXlsx'
import { pointWorkbook } from './pointReportXlsx'
import { buildPointReport } from '../../shared/pointReport'
import { buildXlsx, colName, crc32, excelDate, sheetNames } from './xlsx'

// Pembaca zip sederhana (via central directory) untuk memeriksa isi workbook.
function unzip(buf: Buffer): Map<string, string> {
  const out = new Map<string, string>()
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  const count = buf.readUInt16LE(end + 10)
  let p = buf.readUInt32LE(end + 16)
  for (let i = 0; i < count; i++) {
    const size = buf.readUInt32LE(p + 20)
    const nameLen = buf.readUInt16LE(p + 28)
    const extra = buf.readUInt16LE(p + 30)
    const comment = buf.readUInt16LE(p + 32)
    const off = buf.readUInt32LE(p + 42)
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8')
    const lname = buf.readUInt16LE(off + 26)
    const lextra = buf.readUInt16LE(off + 28)
    const data = inflateRawSync(buf.subarray(off + 30 + lname + lextra, off + 30 + lname + lextra + size))
    expect(crc32(data)).toBe(buf.readUInt32LE(p + 16))
    out.set(name, data.toString('utf8'))
    p += 46 + nameLen + extra + comment
  }
  return out
}

describe('xlsx', () => {
  it('helper kolom, tanggal, dan nama sheet', () => {
    expect([colName(0), colName(25), colName(26), colName(701), colName(702)]).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA'])
    expect(excelDate(new Date(2026, 0, 1, 12, 0))).toBe(46023.5)
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926)
    expect(sheetNames(['16.16 - PENUKAL ABAB LEMATANG ILIR (PALI) KAB.', 'a/b', 'A/B', ''])).toEqual([
      '16.16 - PENUKAL ABAB LEMATANG I',
      'a b',
      'A B (2)',
      'Sheet'
    ])
  })

  it('workbook berisi sheet, gaya, gabung sel, dan grafik', () => {
    const buf = buildXlsx([
      {
        name: 'Data',
        rows: [[{ v: 'Judul & <x>', s: 'head' }, 5, new Date(2026, 10, 23, 9, 0), null, '\u0001teks']],
        merges: ['A1:B1'],
        freeze: { rows: 1, cols: 1 },
        autoFilter: 'A1:E1',
        charts: [
          {
            title: 'Grafik',
            col: 6,
            row: 0,
            cols: 8,
            rows: 15,
            categories: { ref: "'Data'!$A$1:$A$1", values: ['a'] },
            series: [{ name: 'S', ref: "'Data'!$B$1:$B$1", values: [5], color: '2563EB' }]
          }
        ]
      }
    ])
    const files = unzip(buf)
    expect([...files.keys()].sort()).toEqual(
      [
        '[Content_Types].xml',
        '_rels/.rels',
        'docProps/app.xml',
        'docProps/core.xml',
        'xl/_rels/workbook.xml.rels',
        'xl/charts/chart1.xml',
        'xl/drawings/_rels/drawing1.xml.rels',
        'xl/drawings/drawing1.xml',
        'xl/styles.xml',
        'xl/workbook.xml',
        'xl/worksheets/_rels/sheet1.xml.rels',
        'xl/worksheets/sheet1.xml'
      ].sort()
    )
    const sheet = files.get('xl/worksheets/sheet1.xml')!
    expect(sheet).toContain('<t xml:space="preserve">Judul &amp; &lt;x&gt;</t>')
    expect(sheet).toContain('<c r="B1" s="2"><v>5</v></c>')
    expect(sheet).toContain(`<c r="C1" s="8"><v>${excelDate(new Date(2026, 10, 23, 9, 0))}</v></c>`)
    expect(sheet).not.toContain('\u0001')
    expect(sheet).toContain('<mergeCell ref="A1:B1"/>')
    expect(sheet).toContain('state="frozen"')
    expect(sheet).toContain('<drawing r:id="rId1"/>')
    expect(files.get('xl/workbook.xml')).toContain('_xlnm._FilterDatabase')
    expect(files.get('xl/charts/chart1.xml')).toContain("<c:f>'Data'!$B$1:$B$1</c:f>")
    expect(files.get('[Content_Types].xml')).toContain('/xl/charts/chart1.xml')
  })

  it('laporan SLA: sheet Ringkasan + satu sheet per daerah dengan blok Status', () => {
    const base = DEFAULT_REDMINE_SETTINGS.sla
    const at = (h: number, m = 0) => new Date(2026, 10, 23, h, m).toISOString()
    const issue = (id: number, project: string, projectId: number, tracker: string): RmIssue => ({
      id,
      subject: `Ticket ${id}`,
      description: '',
      projectId,
      projectName: project,
      tracker,
      trackerId: 1,
      status: { id: 5, name: 'Closed' },
      priority: { id: 2, name: 'Normal' },
      author: 'a',
      assignedTo: { id: 5, name: 'Budi' },
      mine: false,
      startDate: '2026-11-23',
      dueDate: null,
      doneRatio: 100,
      estimatedHours: 2,
      createdOn: at(9),
      updatedOn: at(10),
      version: '',
      versionId: null,
      product: '',
      points: '',
      deployDate: '',
      deployTime: '',
      testFailedCycle: 0,
      fields: [],
      log: [
        { at: at(9, 2), field: 'assignee', from: '', to: '5', by: 'Lead' },
        { at: at(9, 5), field: 'status', from: 'New', to: 'In Progress', by: 'Budi' },
        { at: at(9, 45), field: 'status', from: 'In Progress', to: 'Closed', by: 'Budi' }
      ]
    })
    const report = buildReport(
      [issue(1, '32.05 - CIANJUR KAB.', 1, 'Support'), issue(2, '53.10 - ENDE KAB.', 2, 'Bug Fix'), issue(3, '53.10 - ENDE KAB.', 2, 'Enhancement')],
      base,
      new Date(2026, 10, 24).getTime(),
      [],
      { from: '2026-11-01', to: '2026-11-30', scope: 'all', project: 'v-tax-implementation' }
    )
    const files = unzip(reportWorkbook(report))
    const wb = files.get('xl/workbook.xml')!
    expect(wb).toContain('name="Ringkasan"')
    expect(wb).toContain('name="32.05 - CIANJUR KAB."')
    expect(wb).toContain('name="53.10 - ENDE KAB."')
    const ende = files.get('xl/worksheets/sheet3.xml')!
    for (const h of ['Status 8', 'Nama Status', 'Waktu Perubahan', 'Durasi (menit)', 'Jumlah Test Failed', 'Status Deployed']) expect(ende).toContain(h)
    expect(ende).toContain('Bug Fix — 1 ticket')
    expect(ende).toContain('Enhancement/Development — 1 ticket')
    // Grafik batang per jenis tracker di sheet Ringkasan.
    expect([...files.keys()].filter((k) => k.startsWith('xl/charts/'))).toHaveLength(3)
  })

  it('laporan Poin: sheet Per Orang, Per Daerah, dan Detail', () => {
    const mk = (id: number, tracker: string, points: string, who: string) =>
      ({
        id,
        subject: `Task ${id}`,
        projectId: 1,
        projectName: '16.07 - BANYUASIN KAB.',
        tracker,
        status: { id: 1, name: 'Deployed' },
        assignedTo: { id: 1, name: who },
        startDate: '2026-12-01',
        dueDate: null,
        createdOn: '2026-12-01T02:00:00Z',
        points
      }) as unknown as RmIssue
    const r = buildPointReport([mk(1, 'Enhancement', '3', 'Budi'), mk(2, 'Support', '', 'Ani'), mk(3, 'Bug Fix', '5', 'Budi')], ['Deployed'], 0, {
      project: 'v-tax-implementation',
      from: '2026-12-01',
      to: '2026-12-31',
      scope: 'all',
      basis: 'start'
    })
    const files = unzip(pointWorkbook(r))
    const wb = files.get('xl/workbook.xml')!
    for (const n of ['Per Orang', 'Per Daerah', 'Detail']) expect(wb).toContain(`name="${n}"`)
    const all = [...files.values()].join('')
    for (const t of ['Poin per Orang', 'Budi', 'Ani', 'Poin kosong', '1 ticket dikecualikan']) expect(all).toContain(t)
  })
})
