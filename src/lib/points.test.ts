import { describe, expect, it } from 'vitest'
import type { RmIssue } from '../../shared/types'
import { allocatePoints, nextWorkDay, pointsInRange } from './points'
import type { TaskRow } from './tasks'

const CAL = { workDays: [1, 2, 3, 4, 5], holidays: ['2026-12-25'] }

function row(id: number, points: number, startDate: string | null, p: Partial<RmIssue> = {}, bucket: TaskRow['bucket'] = 'mine'): TaskRow {
  const issue = {
    id,
    tracker: 'Enhancement',
    mine: true,
    points: String(points),
    startDate,
    dueDate: null,
    ...p
  } as RmIssue
  return { issue, bucket, overdue: false, dueToday: false, area: null, key: null, sla: null, queue: null }
}

describe('pembagian Poin harian', () => {
  it('kelebihan kapasitas dibawa ke hari kerja berikutnya (contoh 6 + 4 poin, kapasitas 8)', () => {
    // Senin 30 Nov: task 6 poin (selesai) lalu task 4 poin -> 2 hari ini, 2 Selasa.
    const days = allocatePoints([row(1, 6, '2026-11-30', {}, 'done'), row(2, 4, '2026-11-30')], 8, CAL)
    expect(days.get('2026-11-30')).toMatchObject({ total: 8, done: 6 })
    expect(days.get('2026-12-01')).toMatchObject({ total: 2, done: 0 })
    const split = days.get('2026-11-30')!.slices.find((x) => x.row.issue.id === 2)!
    expect(split).toMatchObject({ points: 2, total: 4 })
    expect(split.parts).toEqual([
      { date: '2026-11-30', points: 2 },
      { date: '2026-12-01', points: 2 }
    ])
  })

  it('kelebihan Jumat lompat ke Senin; task hari berikutnya mengantre di belakang limpahan', () => {
    const days = allocatePoints([row(1, 10, '2026-11-27'), row(2, 8, '2026-11-30')], 8, CAL)
    expect(days.get('2026-11-27')!.total).toBe(8)
    expect(days.has('2026-11-28')).toBe(false)
    // Senin: 2 limpahan Jumat + 6 dari task 2; sisa 2 ke Selasa.
    expect(days.get('2026-11-30')!.slices.map((x) => [x.row.issue.id, x.points])).toEqual([
      [1, 2],
      [2, 6]
    ])
    expect(days.get('2026-12-01')!.total).toBe(2)
    expect(pointsInRange(days, '2026-11-27', '2026-12-01')).toEqual({ total: 18, done: 0 })
  })

  it('Bug Fix, tanpa Poin, tanpa Start date, dan task orang lain tidak dihitung; Start di hari libur pindah ke hari kerja', () => {
    const days = allocatePoints(
      [
        row(1, 3, '2026-11-30', { tracker: 'Bug Fix' }),
        row(2, 0, '2026-11-30'),
        row(3, 2, null),
        row(4, 2, '2026-11-30', { mine: false }),
        row(5, 1, '2026-12-25')
      ],
      8,
      CAL
    )
    expect(days.has('2026-11-30')).toBe(false)
    expect(days.get('2026-12-28')!.total).toBe(1)
    expect(nextWorkDay('2026-12-26', CAL)).toBe('2026-12-28')
  })

  it('poin pecahan dan task yang lebih besar dari beberapa hari', () => {
    const days = allocatePoints([row(1, 20.5, '2026-11-30')], 8, CAL)
    expect([...days.values()].map((d) => [d.date, d.total])).toEqual([
      ['2026-11-30', 8],
      ['2026-12-01', 8],
      ['2026-12-02', 4.5]
    ])
  })
})
