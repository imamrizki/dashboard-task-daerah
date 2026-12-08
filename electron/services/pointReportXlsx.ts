// Laporan Poin → workbook Excel: "Per Orang", "Per Daerah", dan "Detail" (satu baris per ticket).
import { BASIS_LABEL, type PointGroup, type PointReport, type PointState, type PointSum } from '../../shared/pointReport'
import { buildXlsx, sheetNames, type Cell, type SheetSpec } from './xlsx'

const SCOPE_LABEL = { all: 'Semua ticket', mine: 'Task saya' } as const
const STATE_LABEL: Record<PointState, string> = { done: 'Selesai', open: 'Berjalan', rejected: 'Ditolak' }

const d = (iso: string | null | undefined): Date | null => {
  if (!iso) return null
  const t = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00`) : new Date(iso)
  return Number.isNaN(t.getTime()) ? null : t
}

const fmtDay = (iso: string) => d(iso)?.toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' }) ?? iso

function header(title: string, r: PointReport): Cell[][] {
  return [
    [{ v: title, s: 'title' }],
    [
      {
        v: `Proyek ${r.project} · ${BASIS_LABEL[r.basis]} ${fmtDay(r.from)} s/d ${fmtDay(r.to)} · ${SCOPE_LABEL[r.scope]} · Bug Fix tidak berpoin (${r.bugFix} ticket dikecualikan)`,
        s: 'muted'
      }
    ],
    [{ v: `Dibuat ${new Date(r.generatedAt).toLocaleString('id-ID')} · Poin ticket Rejected tidak dihitung`, s: 'muted' }],
    []
  ]
}

const HEAD = ['Ticket', 'Total Poin', 'Poin Selesai', 'Poin Berjalan', 'Tanpa Poin (ticket)', 'Rejected (ticket)']

function groupSheet(name: string, title: string, first: string, groups: PointGroup[], total: PointSum, r: PointReport): SheetSpec {
  const rows = header(title, r)
  const headRow = rows.length
  rows.push([first, ...HEAD].map((h) => ({ v: h, s: 'head' as const })))
  const line = (label: string, g: PointSum, style?: 'total'): Cell[] => [
    style ? { v: label, s: style } : label,
    { v: g.tickets, s: style ?? 'num' },
    { v: g.points, s: style ?? 'num' },
    { v: g.done, s: style ?? 'num' },
    { v: g.open, s: style ?? 'num' },
    { v: g.missing, s: style ?? (g.missing > 0 ? 'bad' : 'num') },
    { v: g.rejected, s: style ?? 'num' }
  ]
  for (const g of groups) rows.push(line(g.name, g))
  rows.push(line('Total', total, 'total'))
  return { name, rows, widths: [40, 10, 12, 12, 13, 16, 15], freeze: { rows: headRow + 1, cols: 1 } }
}

function detailSheet(name: string, r: PointReport): SheetSpec {
  const rows = header('Detail Poin per Ticket', r)
  const headRow = rows.length
  const head = ['No', 'Issue', 'Project/Daerah', 'Subject', 'Assignee', 'Tracker', 'Status', 'Keterangan', 'Poin', 'Start date', 'Due date', 'Created Date']
  rows.push(head.map((h) => ({ v: h, s: 'head' as const })))
  r.rows.forEach((x, i) => {
    rows.push([
      { v: i + 1, s: 'num' },
      { v: x.id, s: 'num' },
      x.project,
      x.subject,
      x.assignee,
      x.tracker,
      x.status,
      x.missing ? 'Poin kosong' : STATE_LABEL[x.state],
      { v: x.missing ? null : x.points, s: x.missing ? 'bad' : 'num' },
      { v: d(x.startDate), s: 'date' },
      { v: d(x.dueDate), s: 'date' },
      { v: d(x.created), s: 'datetime' }
    ])
  })
  return {
    name,
    rows,
    widths: [5, 8, 26, 48, 22, 14, 14, 12, 7, 11, 11, 16],
    freeze: { rows: headRow + 1, cols: 0 },
    autoFilter: r.rows.length > 0 ? `A${headRow + 1}:L${headRow + 1 + r.rows.length}` : undefined
  }
}

export function pointWorkbook(r: PointReport): Buffer {
  const [a, b, c] = sheetNames(['Per Orang', 'Per Daerah', 'Detail'])
  return buildXlsx([
    groupSheet(a!, 'Poin per Orang', 'Assignee', r.people, r.total, r),
    groupSheet(b!, 'Poin per Daerah', 'Project/Daerah', r.areas, r.total, r),
    detailSheet(c!, r)
  ])
}
