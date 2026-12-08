import { describe, expect, it } from 'vitest'
import { buildPointReport, checkPointRequest, parsePoints } from './pointReport'
import type { RmIssue } from './types'

let n = 0
function issue(p: Partial<RmIssue> & { who?: string; st?: string }): RmIssue {
  const { who, st, ...rest } = p
  return {
    id: ++n,
    subject: 's',
    description: '',
    projectId: 1,
    projectName: '16.07 - BANYUASIN KAB.',
    tracker: 'Enhancement',
    trackerId: 2,
    status: { id: 1, name: st ?? 'In Progress' },
    priority: { id: 2, name: 'Normal' },
    author: 'a',
    assignedTo: who === '' ? null : { id: 5, name: who ?? 'Budi' },
    mine: false,
    startDate: '2026-12-01',
    dueDate: null,
    doneRatio: 0,
    estimatedHours: null,
    createdOn: '2026-12-01T02:00:00Z',
    updatedOn: '2026-12-01T02:00:00Z',
    version: '',
    versionId: null,
    product: '',
    points: '2',
    deployDate: '',
    deployTime: '',
    testFailedCycle: 0,
    fields: [],
    ...rest
  }
}

const meta = { project: 'p', from: '2026-12-01', to: '2026-12-31', scope: 'all' as const, basis: 'start' as const }

describe('pointReport', () => {
  it('menjumlahkan poin per orang dan daerah; Bug Fix dikecualikan, Rejected tidak dihitung', () => {
    const r = buildPointReport(
      [
        issue({ points: '3', st: 'Deployed' }),
        issue({ points: '2,5' }),
        issue({ points: '', who: 'Ani' }),
        issue({ points: '4', who: 'Ani', st: 'Rejected', projectId: 2, projectName: '16.71 - PALEMBANG KOTA' }),
        issue({ points: '8', tracker: 'Bug Fix' }),
        issue({ points: '1', who: '' })
      ],
      ['Deployed', 'Closed', 'Rejected'],
      0,
      meta
    )
    expect(r.bugFix).toBe(1)
    expect(r.total).toEqual({ tickets: 5, points: 6.5, done: 3, open: 3.5, missing: 1, rejected: 1 })
    expect(r.people.map((p) => [p.name, p.points, p.done, p.open, p.missing, p.rejected])).toEqual([
      ['Budi', 5.5, 3, 2.5, 0, 0],
      ['Ani', 0, 0, 0, 1, 1],
      ['(tanpa assignee)', 1, 0, 1, 0, 0]
    ])
    expect(r.areas.map((a) => [a.name, a.tickets, a.points])).toEqual([
      ['16.07 - BANYUASIN KAB.', 4, 6.5],
      ['16.71 - PALEMBANG KOTA', 1, 0]
    ])
  })

  it('parsePoints dan validasi permintaan', () => {
    expect(parsePoints(' 1,5 ')).toBe(1.5)
    expect(parsePoints('')).toBeNull()
    expect(parsePoints('abc')).toBeNull()
    expect(checkPointRequest(meta)).toBeNull()
    expect(checkPointRequest({ ...meta, basis: 'x' as never })).toMatch(/Dasar/)
    expect(checkPointRequest({ ...meta, from: '2027-01-01' })).toMatch(/melewati/)
  })
})
