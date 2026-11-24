// Laporan SLA → workbook Excel sesuai Pedoman bagian 5:
// - "Ringkasan": pelanggaran dan Test Failed per daerah × jenis tracker, rata-rata durasi per tahapan + grafik batang;
// - satu sheet per Project/Daerah, dikelompokkan per jenis tracker, dengan blok Status 1..n.
import { KIND_LABEL, REPORT_KINDS, type ReportKind, type ReportRow, type SlaReport } from '../../shared/slaReport'
import type { SlaKind } from '../../shared/sla'
import { buildXlsx, cellRef, colName, quoteSheet, sheetNames, type Cell, type ChartSpec, type SheetSpec } from './xlsx'

const MIN_STATUS_BLOCKS = 8

const d = (iso: string | null | undefined): Date | null => {
  if (!iso) return null
  // "YYYY-MM-DD" diperlakukan sebagai tanggal lokal (bukan UTC tengah malam).
  const t = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00`) : new Date(iso)
  return Number.isNaN(t.getTime()) ? null : t
}

const dateCell = (iso: string | null): Cell => ({ v: d(iso), s: 'date' })
const timeCell = (iso: string | null): Cell => ({ v: d(iso), s: 'datetime' })
const round = (n: number | null) => (n === null ? null : Math.round(n))

const SCOPE_LABEL = { all: 'Semua ticket', mine: 'Task saya' } as const

function fmtDay(iso: string): string {
  const t = d(iso)
  return t ? t.toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' }) : iso
}

// ---------- sheet per daerah ----------

const FIXED_HEAD = [
  'No',
  'Issue',
  'Project',
  'Subject',
  'Assignee',
  'Tracker',
  'Status',
  'Priority',
  'Updated',
  'Start date',
  'Due date',
  '% Done',
  'Estimated time',
  'Created Date',
  'Assign Time',
  'Tanggal Deploy'
]
const TAIL_HEAD = [
  'Status Deployed',
  'Jumlah Test Failed',
  'Total Waktu (Request Date s/d Close, menit kerja)',
  'Total Pengerjaan (Assign Time s/d Testing, menit kerja)',
  'Kategori SLA',
  'Jumlah Pelanggaran SLA'
]
const FIXED_W = [5, 8, 22, 42, 20, 13, 13, 9, 16, 11, 11, 7, 9, 16, 16, 16]
const TAIL_W = [30, 10, 16, 16, 22, 11]

function regionSheet(name: string, project: string, rows: ReportRow[], report: SlaReport): SheetSpec {
  const blocks = Math.max(MIN_STATUS_BLOCKS, ...rows.map((r) => r.statuses.length))
  const width = FIXED_HEAD.length + blocks * 3 + TAIL_HEAD.length
  const out: Cell[][] = []
  const merges: string[] = []

  out.push([{ v: project, s: 'title' }])
  out.push([
    { v: `Laporan SLA · ${fmtDay(report.from)} s/d ${fmtDay(report.to)} (Created Date) · ${SCOPE_LABEL[report.scope]} · ${rows.length} ticket`, s: 'muted' }
  ])
  out.push([])

  // Dua baris judul: blok Status k digabung di atas tiga sub-kolomnya.
  const h1: Cell[] = []
  const h2: Cell[] = []
  const headRow = out.length
  FIXED_HEAD.forEach((h, i) => {
    h1.push({ v: h, s: 'head' })
    h2.push({ v: null, s: 'head' })
    merges.push(`${cellRef(i, headRow)}:${cellRef(i, headRow + 1)}`)
  })
  for (let k = 0; k < blocks; k++) {
    const c = FIXED_HEAD.length + k * 3
    h1.push({ v: `Status ${k + 1}`, s: 'head' }, { v: null, s: 'head' }, { v: null, s: 'head' })
    h2.push({ v: 'Nama Status', s: 'head' }, { v: 'Waktu Perubahan', s: 'head' }, { v: 'Durasi (menit)', s: 'head' })
    merges.push(`${cellRef(c, headRow)}:${cellRef(c + 2, headRow)}`)
  }
  TAIL_HEAD.forEach((h, i) => {
    const c = FIXED_HEAD.length + blocks * 3 + i
    h1.push({ v: h, s: 'head' })
    h2.push({ v: null, s: 'head' })
    merges.push(`${cellRef(c, headRow)}:${cellRef(c, headRow + 1)}`)
  })
  out.push(h1, h2)

  for (const kind of REPORT_KINDS) {
    const list = rows.filter((r) => r.kind === kind)
    if (list.length === 0) continue
    const g = out.length
    const breaches = list.reduce((n, r) => n + r.breaches, 0)
    const failed = list.reduce((n, r) => n + r.testFailed, 0)
    const label = `${KIND_LABEL[kind]} — ${list.length} ticket${kind === 'other' ? ' (tanpa SLA)' : ` · ${breaches} pelanggaran · ${failed} Test Failed`}`
    out.push([{ v: label, s: 'group' }, ...Array.from({ length: width - 1 }, () => ({ v: null, s: 'group' as const }))])
    merges.push(`${cellRef(0, g)}:${cellRef(width - 1, g)}`)
    list.forEach((r, n) => {
      const line: Cell[] = [
        n + 1,
        r.id,
        r.project,
        r.subject,
        r.assignee,
        r.tracker,
        r.status,
        r.priority,
        timeCell(r.updated),
        dateCell(r.startDate),
        dateCell(r.dueDate),
        r.doneRatio,
        r.estimated,
        timeCell(r.created),
        timeCell(r.assignTime),
        timeCell(r.deployTime)
      ]
      for (let k = 0; k < blocks; k++) {
        const st = r.statuses[k]
        line.push(st?.name ?? null, st ? timeCell(st.at) : null, st?.minutes ?? null)
      }
      line.push(
        r.deployed,
        r.kind === 'other' ? null : r.testFailed,
        round(r.totalMinutes),
        round(r.workMinutes),
        r.kind === 'other' ? '' : r.hasLog ? r.category : 'Riwayat tidak terbaca',
        r.kind === 'other' || !r.hasLog ? null : { v: r.breaches, s: r.breaches > 0 ? 'bad' : 'num' }
      )
      // Sel kosong tetap diberi garis agar tabel rapi.
      out.push(line.map((c) => (c === null || c === undefined || c === '' ? { v: null, s: 'cell' } : c)))
    })
  }

  const widths = [...FIXED_W, ...Array.from({ length: blocks }, () => [14, 16, 9]).flat(), ...TAIL_W]
  return { name, rows: out, merges, widths, freeze: { rows: headRow + 2, cols: 2 } }
}

// ---------- ringkasan ----------

const SUM_KINDS: ReportKind[] = ['support', 'bug', 'dev']

function summarySheet(report: SlaReport, sheetName: string): SheetSpec {
  const out: Cell[][] = []
  const merges: string[] = []
  out.push([{ v: 'Ringkasan SLA per Daerah', s: 'title' }])
  out.push([{ v: `Proyek ${report.project} · Created Date ${fmtDay(report.from)} s/d ${fmtDay(report.to)} · ${SCOPE_LABEL[report.scope]}`, s: 'muted' }])
  out.push([
    {
      v: `Dibuat ${new Date(report.generatedAt).toLocaleString('id-ID')} · ${report.rows.length} ticket · ${report.groups.length} daerah${
        report.missingLogs > 0 ? ` · ${report.missingLogs} ticket tanpa riwayat (SLA tidak dihitung)` : ''
      }`,
      s: 'muted'
    }
  ])
  out.push([])

  // Tabel 1: per daerah. Tiap jenis tracker: Ticket, Pelanggaran, Test Failed.
  const t1 = out.length
  const h1: Cell[] = [{ v: 'Project/Daerah', s: 'head' }]
  const h2: Cell[] = [{ v: null, s: 'head' }]
  merges.push(`A${t1 + 1}:A${t1 + 2}`)
  let col = 1
  for (const k of SUM_KINDS) {
    h1.push({ v: KIND_LABEL[k], s: 'head' }, { v: null, s: 'head' }, { v: null, s: 'head' })
    h2.push({ v: 'Ticket', s: 'head' }, { v: 'Pelanggaran', s: 'head' }, { v: 'Test Failed', s: 'head' })
    merges.push(`${cellRef(col, t1)}:${cellRef(col + 2, t1)}`)
    col += 3
  }
  for (const h of ['Lainnya (ticket)', 'Total Ticket', 'Total Pelanggaran', 'Ticket Lewat SLA', 'Jumlah Test Failed']) {
    h1.push({ v: h, s: 'head' })
    h2.push({ v: null, s: 'head' })
    merges.push(`${cellRef(col, t1)}:${cellRef(col, t1 + 1)}`)
    col++
  }
  out.push(h1, h2)
  const line = (name: string, c: SlaReport['groups'][number]['counts'], t: SlaReport['groups'][number]['total'], style?: 'total') => {
    const v = (x: number, bad = false): Cell => ({ v: x, s: style ?? (bad && x > 0 ? 'bad' : 'num') })
    const row: Cell[] = [style ? { v: name, s: style } : name]
    for (const k of SUM_KINDS) row.push(v(c[k].tickets), v(c[k].breaches, true), v(c[k].testFailed))
    row.push(v(c.other.tickets), v(t.tickets), v(t.breaches, true), v(t.breachedTickets, true), v(t.testFailed))
    return row
  }
  report.groups.forEach((g) => out.push(line(g.project, g.counts, g.total)))
  const sum = (pick: (g: SlaReport['groups'][number]) => { tickets: number; breaches: number; breachedTickets: number; testFailed: number }) =>
    report.groups.reduce(
      (a, g) => {
        const x = pick(g)
        return {
          tickets: a.tickets + x.tickets,
          breaches: a.breaches + x.breaches,
          breachedTickets: a.breachedTickets + x.breachedTickets,
          testFailed: a.testFailed + x.testFailed
        }
      },
      { tickets: 0, breaches: 0, breachedTickets: 0, testFailed: 0 }
    )
  const totals = Object.fromEntries(REPORT_KINDS.map((k) => [k, sum((g) => g.counts[k])])) as SlaReport['groups'][number]['counts']
  out.push(
    line(
      'Total',
      totals,
      sum((g) => g.total),
      'total'
    )
  )
  out.push([])

  // Tabel 2: rata-rata durasi aktual per tahapan dibanding batas, per jenis tracker, masing-masing dengan grafik.
  const charts: ChartSpec[] = []
  const chartCol = 6
  out.push([{ v: 'Batas SLA vs rata-rata waktu aktual per tahapan (menit kerja)', s: 'bold' }])
  out.push([
    { v: 'Hanya tahapan yang sudah selesai dan tidak dilewati. Batas tahap In Progress adalah rata-rata batas tiap ticket (mengikuti estimasi).', s: 'muted' }
  ])
  for (const kind of SUM_KINDS as SlaKind[]) {
    const list = report.stageAvg.filter((x) => x.kind === kind)
    if (list.length === 0) continue
    out.push([{ v: KIND_LABEL[kind], s: 'bold' }])
    const head = out.length
    out.push(['Tahapan', 'Batas SLA (menit)', 'Rata-rata aktual (menit)', 'Jumlah tahapan', 'Lewat batas'].map((h) => ({ v: h, s: 'head' as const })))
    for (const x of list) out.push([`${x.no}. ${x.label}`, Math.round(x.limit), Math.round(x.avg), x.count, { v: x.over, s: x.over > 0 ? 'bad' : 'num' }])
    const first = head + 1
    const lastRow = head + list.length
    const ref = (c: number) => `${quoteSheet(sheetName)}!$${colName(c)}$${first + 1}:$${colName(c)}$${lastRow + 1}`
    charts.push({
      title: `${KIND_LABEL[kind]}: batas SLA vs rata-rata aktual`,
      col: chartCol,
      row: head - 1,
      cols: 9,
      rows: 16,
      categories: { ref: ref(0), values: list.map((x) => `${x.no}. ${x.label}`) },
      series: [
        { name: 'Batas SLA', ref: ref(1), values: list.map((x) => Math.round(x.limit)), color: '94A3B8' },
        { name: 'Rata-rata aktual', ref: ref(2), values: list.map((x) => Math.round(x.avg)), color: '2563EB' }
      ],
      yTitle: 'menit kerja'
    })
    // Blok berikutnya dimulai di bawah grafik agar tidak bertumpuk.
    const next = head - 1 + 18
    while (out.length < next) out.push([])
  }

  return {
    name: sheetName,
    rows: out,
    merges,
    widths: [44, 14, 14, 14, 14, 12, 12, 12, 12, 12, 12, 12, 12, 14, 14],
    charts
  }
}

export function reportWorkbook(report: SlaReport): Buffer {
  const names = sheetNames(['Ringkasan', ...report.groups.map((g) => g.project)])
  const sheets: SheetSpec[] = [summarySheet(report, names[0]!)]
  report.groups.forEach((g, i) => {
    sheets.push(
      regionSheet(
        names[i + 1]!,
        g.project,
        report.rows.filter((r) => r.projectId === g.projectId),
        report
      )
    )
  })
  return buildXlsx(sheets)
}
