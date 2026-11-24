import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

// Redmine tiruan + Electron tiruan: menguji alur polling -> deteksi -> notifikasi tanpa jendela/jaringan sungguhan.
const h = vi.hoisted(() => {
  const files = new Map<string, unknown>()
  const notes: { title: string; body: string }[] = []
  const state = {
    issues: [] as Record<string, unknown>[],
    journals: {} as Record<number, unknown[]>,
    requests: [] as string[]
  }
  return { files, notes, state }
})

vi.mock('electron', () => {
  class Notification {
    static isSupported = () => true
    constructor(private o: { title: string; body: string }) {}
    on() {}
    show() {
      h.notes.push({ title: this.o.title, body: this.o.body })
    }
  }
  return {
    Notification,
    BrowserWindow: { getAllWindows: () => [] },
    powerMonitor: { on: () => {} },
    net: {
      fetch: async (url: string) => {
        const u = new URL(url)
        h.state.requests.push(u.pathname)
        const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 })
        if (u.pathname === '/users/current.json') return json({ user: { id: 149, login: 'imam', firstname: 'Imam', lastname: 'Julian' } })
        if (u.pathname === '/issue_statuses.json') {
          return json({
            issue_statuses: [
              { id: 2, name: 'In Progress', is_closed: false },
              { id: 11, name: 'Test-Passed', is_closed: false },
              { id: 17, name: 'Ready to test', is_closed: false }
            ]
          })
        }
        if (u.pathname === '/issues.json') return json({ issues: h.state.issues, total_count: h.state.issues.length })
        const m = /^\/issues\/(\d+)\.json$/.exec(u.pathname)
        if (m) {
          const id = Number(m[1])
          const raw = h.state.issues.find((i) => i.id === id)
          return json({ issue: { ...raw, journals: h.state.journals[id] ?? [], allowed_statuses: [] } })
        }
        return new Response('', { status: 404 })
      }
    }
  }
})

vi.mock('./storage', () => ({
  readJson: (n: string) => h.files.get(n) ?? null,
  writeJson: (n: string, v: unknown) => void h.files.set(n, JSON.parse(JSON.stringify(v))),
  readEncrypted: (n: string) => h.files.get(n) ?? null,
  writeEncrypted: (n: string, v: unknown) => void h.files.set(n, JSON.parse(JSON.stringify(v)))
}))

import { DEFAULT_REDMINE_SETTINGS } from '../../shared/types'
import * as R from './redmineService'

const issue = (id: number, over: Record<string, unknown> = {}) => ({
  id,
  project: { id: 140, name: '16.07 - BANYUASIN KAB.' },
  tracker: { id: 1, name: 'Bug Fix' },
  status: { id: 2, name: 'In Progress' },
  priority: { id: 3, name: 'High' },
  author: { id: 234, name: 'Rayyan' },
  assigned_to: { id: 149, name: 'Imam Julian' },
  subject: `Task ${id}`,
  due_date: '2099-01-01',
  done_ratio: 10,
  custom_fields: [],
  created_on: '2026-11-16T04:00:00Z',
  updated_on: '2026-11-16T08:00:00Z',
  ...over
})

let baseline: Awaited<ReturnType<typeof R.refresh>>

beforeAll(async () => {
  // Data tiruan harus siap sebelum saveSettings, karena menyimpan pengaturan memicu polling pertama di latar belakang.
  h.state.issues = [issue(1, { status: { id: 17, name: 'Ready to test' } }), issue(2, { due_date: '2020-01-01' })]
  // Notifikasi SLA diuji terpisah di sla.test.ts; di sini dimatikan agar hitungan notifikasi perubahan tetap pasti.
  R.saveSettings(
    { ...DEFAULT_REDMINE_SETTINGS, baseUrl: 'https://redmine.test', apiKey: 'KEY', sla: { ...DEFAULT_REDMINE_SETTINGS.sla, notify: false } },
    () => {}
  )
  baseline = await R.refresh()
})

it('riwayat SLA diambil sekali dan dipakai ulang selama task tidak berubah', async () => {
  expect(baseline.issues.every((i) => Array.isArray(i.log))).toBe(true)
  h.state.requests.length = 0
  await R.refresh()
  expect(h.state.requests.filter((p) => /^\/issues\/\d+\.json$/.test(p))).toEqual([])
})

afterAll(() => R.stop())

describe('redmineService polling', () => {
  it('putaran pertama = baseline: hanya pengingat berbasis waktu, tanpa notifikasi perubahan', async () => {
    const snap = baseline
    expect(snap.issues).toHaveLength(2)
    expect(snap.me).toEqual({ id: 149, name: 'Imam Julian' })
    // Task #2 sudah lewat jatuh tempo -> satu notifikasi overdue; #1 (Ready to test) tidak.
    expect(h.notes.map((n) => n.title)).toEqual(['Task lewat jatuh tempo'])
    expect(R.loadSnapshot()?.issues).toHaveLength(2)
  })

  it('perubahan oleh orang lain memicu notifikasi; overdue tidak diulang', async () => {
    h.notes.length = 0
    h.state.issues = [
      issue(1, { status: { id: 11, name: 'Test-Passed' }, updated_on: '2026-11-17T01:00:00Z' }),
      issue(2, { due_date: '2020-01-01' }),
      issue(3, { subject: 'Baru masuk', updated_on: '2026-11-17T01:05:00Z' })
    ]
    h.state.journals[1] = [
      {
        id: 5,
        user: { id: 5, name: 'QA Satu' },
        notes: 'Lolos',
        created_on: '2026-11-17T01:00:00Z',
        details: [{ property: 'attr', name: 'status_id', old_value: '17', new_value: '11' }]
      }
    ]
    await R.refresh()
    expect(h.notes.map((n) => n.title).sort()).toEqual(['Task baru untuk Anda', 'Test-Passed: siap deploy'])
    expect(h.notes.find((n) => n.title.startsWith('Test-Passed'))?.body).toContain('#1')
  })

  it('tidak ada perubahan -> tidak ada notifikasi dan tidak ada request riwayat', async () => {
    h.notes.length = 0
    h.state.requests.length = 0
    await R.refresh()
    expect(h.notes).toEqual([])
    expect(h.state.requests.some((p) => /^\/issues\/\d+\.json$/.test(p))).toBe(false)
  })

  it('perubahan oleh saya sendiri tidak dinotifikasikan', async () => {
    h.notes.length = 0
    h.state.issues = [
      issue(1, { status: { id: 11, name: 'Test-Passed' }, updated_on: '2026-11-17T01:00:00Z' }),
      issue(2, { due_date: '2020-01-01', status: { id: 17, name: 'Ready to test' }, updated_on: '2026-11-17T03:00:00Z' }),
      issue(3, { subject: 'Baru masuk', updated_on: '2026-11-17T01:05:00Z' })
    ]
    h.state.journals[2] = [
      {
        id: 9,
        user: { id: 149, name: 'Imam Julian' },
        notes: '',
        created_on: '2026-11-17T03:00:00Z',
        details: [{ property: 'attr', name: 'status_id', old_value: '2', new_value: '17' }]
      }
    ]
    await R.refresh()
    expect(h.notes).toEqual([])
  })

  it('lonjakan lebih dari 3 peristiwa digabung menjadi satu notifikasi', async () => {
    h.notes.length = 0
    const base = h.state.issues
    const extra = [10, 11, 12, 13].map((id) => issue(id, { updated_on: '2026-11-17T04:00:00Z' }))
    h.state.issues = [...base, ...extra]
    await R.refresh()
    expect(h.notes).toHaveLength(1)
    expect(h.notes[0]!.title).toBe('4 pembaruan task Redmine')
  })

  it('API key tidak pernah keluar lewat tampilan pengaturan', () => {
    const v = R.getView()
    expect(v.hasKey).toBe(true)
    expect(JSON.stringify(v)).not.toContain('KEY')
  })
})
