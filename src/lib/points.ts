// Pembagian Poin task ke hari kerja dengan kapasitas harian.
//
// Task milik saya (bukan Bug Fix, Poin > 0, ada Start date) diurutkan menurut Start date lalu dialokasikan berurutan:
// tiap task mulai di Start date-nya (atau hari kerja berikutnya bila jatuh di hari libur), mengisi sisa kapasitas hari itu,
// dan kelebihannya dibawa ke hari kerja berikutnya. Contoh kapasitas 8: hari ini sudah 6 poin, task 4 poin -> 2 hari ini, 2 besok.
import { useMemo } from 'react'
import type { SlaSettings } from '../../shared/types'
import { isBugFix, type TaskRow } from './tasks'

export interface PointSlice {
  row: TaskRow
  // Bagian poin task pada hari ini.
  points: number
  // Poin penuh task.
  total: number
  // Seluruh pembagian task ini per hari (berurutan); lebih dari satu berarti melintasi hari.
  parts: { date: string; points: number }[]
}

export interface DayPoints {
  date: string
  slices: PointSlice[]
  total: number
  // Bagian dari task yang sudah selesai (Deployed/Closed).
  done: number
}

const round = (n: number) => Math.round(n * 100) / 100

// 2.5 -> "2,5"
export const fmtPts = (n: number): string => String(round(n)).replace('.', ',')

const toDate = (ymd: string) => new Date(`${ymd}T00:00:00Z`)
const toYmd = (d: Date) => d.toISOString().slice(0, 10)

export function addDays(ymd: string, n: number): string {
  const d = toDate(ymd)
  d.setUTCDate(d.getUTCDate() + n)
  return toYmd(d)
}

type Cal = Pick<SlaSettings, 'workDays' | 'holidays'>

export const isWorkDay = (ymd: string, s: Cal): boolean => s.workDays.includes(toDate(ymd).getUTCDay()) && !s.holidays.includes(ymd)

// Hari kerja pada atau sesudah tanggal ini (dibatasi agar pengaturan aneh tidak membuat perulangan tanpa akhir).
export function nextWorkDay(ymd: string, s: Cal, inclusive = true): string {
  let d = inclusive ? ymd : addDays(ymd, 1)
  for (let i = 0; i < 400 && !isWorkDay(d, s); i++) d = addDays(d, 1)
  return d
}

export const pointsOf = (r: TaskRow): number => (isBugFix(r.issue) ? 0 : Number(r.issue.points) || 0)

// Task yang ikut pembagian poin.
export const pointRows = (rows: TaskRow[]): TaskRow[] => rows.filter((r) => r.issue.mine && pointsOf(r) > 0 && !!r.issue.startDate)

export function allocatePoints(rows: TaskRow[], capacity: number, s: Cal): Map<string, DayPoints> {
  const cap = capacity > 0 ? capacity : 8
  // Urutan dalam satu hari: yang sudah selesai dulu (sudah dikerjakan), lalu jatuh tempo terdekat, lalu task lebih lama.
  const list = pointRows(rows).sort((a, b) => {
    const sa = a.issue.startDate!.slice(0, 10)
    const sb = b.issue.startDate!.slice(0, 10)
    if (sa !== sb) return sa < sb ? -1 : 1
    const da = a.bucket === 'done' ? 0 : 1
    const db = b.bucket === 'done' ? 0 : 1
    if (da !== db) return da - db
    const ua = a.issue.dueDate ?? '9999-12-31'
    const ub = b.issue.dueDate ?? '9999-12-31'
    if (ua !== ub) return ua < ub ? -1 : 1
    return a.issue.id - b.issue.id
  })

  const days = new Map<string, DayPoints>()
  const dayOf = (date: string) => {
    let d = days.get(date)
    if (!d) days.set(date, (d = { date, slices: [], total: 0, done: 0 }))
    return d
  }

  // Hari yang sedang diisi dan sisa kapasitasnya; kelebihan task sebelumnya mendorong task berikutnya ke hari setelahnya.
  let cursor = ''
  let free = 0
  for (const row of list) {
    const total = pointsOf(row)
    const start = nextWorkDay(row.issue.startDate!.slice(0, 10), s)
    if (start > cursor) {
      cursor = start
      free = cap
    }
    let left = total
    const parts: { date: string; points: number }[] = []
    while (left > 0) {
      if (free <= 0) {
        cursor = nextWorkDay(cursor, s, false)
        free = cap
      }
      const take = round(Math.min(left, free))
      parts.push({ date: cursor, points: take })
      left = round(left - take)
      free = round(free - take)
    }
    for (const p of parts) {
      const d = dayOf(p.date)
      d.slices.push({ row, points: p.points, total, parts })
      d.total = round(d.total + p.points)
      if (row.bucket === 'done') d.done = round(d.done + p.points)
    }
  }
  return days
}

export function useDayPoints(rows: TaskRow[], s: SlaSettings | undefined): Map<string, DayPoints> {
  return useMemo(() => allocatePoints(rows, s?.pointsPerDay ?? 8, s ?? { workDays: [1, 2, 3, 4, 5], holidays: [] }), [rows, s])
}

// Jumlah poin dalam rentang tanggal (inklusif) menurut pembagian harian.
export function pointsInRange(days: Map<string, DayPoints>, from: string, to: string): { total: number; done: number } {
  let total = 0
  let done = 0
  for (const d of days.values()) {
    if (d.date < from || d.date > to) continue
    total += d.total
    done += d.done
  }
  return { total: round(total), done: round(done) }
}
