import { describe, expect, it } from 'vitest'
import { AppError } from './errors'
import {
  getCurrentUser,
  getIssue,
  getIssueTrackers,
  downloadAttachment,
  getIssueMeta,
  listGroupMembers,
  listGroups,
  listMyClosedIssues,
  listMyIssues,
  listTeamIssues,
  updateIssue,
  type FetchFn,
  type RmConfig
} from './redmineClient'

const cfg: RmConfig = { baseUrl: 'https://redmine.example.id/', apiKey: 'KEY123', timeoutMs: 5000 }

interface Call {
  url: string
  init: RequestInit
}

function mock(responses: { status?: number; body?: unknown }[]): { fn: FetchFn; calls: Call[] } {
  const calls: Call[] = []
  let n = 0
  const fn: FetchFn = async (url, init) => {
    calls.push({ url, init: init ?? {} })
    const r = responses[Math.min(n++, responses.length - 1)]!
    // Status tanpa isi (204) tidak boleh punya body di konstruktor Response.
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status ?? 200 })
  }
  return { fn, calls }
}

const issueRaw = (id: number) => ({
  id,
  project: { id: 1, name: '16.07 - X KAB.' },
  status: { id: 1, name: 'New' },
  assigned_to: { id: 149, name: 'Saya' },
  subject: 's'
})

const code = async (p: Promise<unknown>) => {
  try {
    await p
  } catch (e) {
    return e instanceof AppError ? e.code : 'bukan AppError'
  }
  return 'tidak error'
}

describe('redmineClient', () => {
  it('mengirim API key lewat header, tidak di URL, dan tidak mengikuti redirect', async () => {
    const { fn, calls } = mock([{ body: { user: { id: 149, login: 'imam', firstname: 'Imam', lastname: 'Julian' } } }])
    const u = await getCurrentUser(cfg, fn)
    expect(u).toEqual({ id: 149, login: 'imam', name: 'Imam Julian', groups: [], groupNames: [] })
    expect(calls[0]!.url).toBe('https://redmine.example.id/users/current.json?include=groups')
    expect((calls[0]!.init.headers as Record<string, string>)['X-Redmine-API-Key']).toBe('KEY123')
    expect(calls[0]!.url).not.toContain('KEY123')
    expect(calls[0]!.init.redirect).toBe('error')
  })

  it('grup pengguna beserta namanya (untuk tanda "grup saya")', async () => {
    const { fn } = mock([{ body: { user: { id: 149, login: 'imam', groups: [{ id: 248, name: 'Team  PDL Retribusi' }, { name: 'tanpa id' }] } } }])
    const u = await getCurrentUser(cfg, fn)
    expect(u.groups).toEqual([248])
    expect(u.groupNames).toEqual([{ id: 248, name: 'Team PDL Retribusi' }])
  })

  it('tracker beberapa task dalam satu permintaan; task tak terlihat tidak ada di hasil', async () => {
    const { fn, calls } = mock([{ body: { issues: [{ id: 146190, tracker: { id: 1, name: 'Bug Fix' } }, { id: 146195, tracker: { id: 9, name: 'Enhancement' } }] } }])
    expect(await getIssueTrackers(cfg, fn, [146190, 146195, 999])).toEqual({ 146190: 'Bug Fix', 146195: 'Enhancement' })
    expect(calls).toHaveLength(1)
    const u = new URL(calls[0]!.url)
    expect(u.searchParams.get('issue_id')).toBe('146190,146195,999')
    expect(u.searchParams.get('status_id')).toBe('*')
    expect(await getIssueTrackers(cfg, fn, [])).toEqual({})
    expect(calls).toHaveLength(1)
  })

  it('paginasi 100 per halaman sampai total_count', async () => {
    const page = (from: number, n: number) => ({ issues: Array.from({ length: n }, (_, i) => issueRaw(from + i)), total_count: 150 })
    const { fn, calls } = mock([{ body: page(1, 100) }, { body: page(101, 50) }])
    const list = await listMyIssues(cfg, fn, 149)
    expect(list).toHaveLength(150)
    expect(calls).toHaveLength(2)
    const q = new URL(calls[1]!.url).searchParams
    expect(q.get('offset')).toBe('100')
    expect(q.get('assigned_to_id')).toBe('me')
    expect(q.get('status_id')).toBe('open')
  })

  it('pantau tim: hanya task yang masih di grup, atau termasuk anggota lewat filter Assignee\'s group', async () => {
    const { fn, calls } = mock([{ body: { issues: [issueRaw(5)], total_count: 1 } }])
    expect((await listTeamIssues(cfg, fn, 149, 248, false)).map((i) => i.id)).toEqual([5])
    let q = new URL(calls[0]!.url).searchParams
    expect(q.get('assigned_to_id')).toBe('248')
    expect(q.get('status_id')).toBe('open')

    await listTeamIssues(cfg, fn, 149, 248, true)
    q = new URL(calls[1]!.url).searchParams
    expect(q.get('set_filter')).toBe('1')
    expect(q.getAll('f[]')).toEqual(['status_id', 'member_of_group'])
    expect(q.get('op[status_id]')).toBe('o')
    expect(q.get('op[member_of_group]')).toBe('=')
    expect(q.getAll('v[member_of_group][]')).toEqual(['248'])
    expect(q.has('assigned_to_id')).toBe(false)
  })

  it('daftar tim: /groups.json bila boleh; bila ditolak (bukan admin) dari keanggotaan proyek', async () => {
    const admin = mock([{ body: { groups: [{ id: 2, name: 'Team  PDL Retribusi' }, { id: 1, name: 'Team Add Ons' }] } }])
    expect(await listGroups(cfg, admin.fn, [10])).toEqual([
      { id: 1, name: 'Team Add Ons' },
      { id: 2, name: 'Team PDL Retribusi' }
    ])
    expect(admin.calls).toHaveLength(1)

    const user = mock([
      { status: 403 },
      { body: { memberships: [{ group: { id: 7, name: 'Team PBB BPHTB' } }, { user: { id: 3, name: 'Orang' } }] } }
    ])
    expect(await listGroups(cfg, user.fn, [10, 10])).toEqual([{ id: 7, name: 'Team PBB BPHTB' }])
    expect(user.calls.map((c) => new URL(c.url).pathname)).toEqual(['/groups.json', '/projects/10/memberships.json'])
  })

  it('anggota tim: daftar grup untuk admin, assignee task terbuka tim bila ditolak', async () => {
    const admin = mock([{ body: { group: { id: 5, users: [{ id: 3, name: 'Budi' }, { id: 2, name: 'Ani' }] } } }])
    expect(await listGroupMembers(cfg, admin.fn, 149, 5)).toEqual({ complete: true, members: [{ id: 2, name: 'Ani' }, { id: 3, name: 'Budi' }] })
    expect(new URL(admin.calls[0]!.url).searchParams.get('include')).toBe('users')

    const user = mock([
      { status: 403 },
      {
        body: {
          issues: [
            { ...issueRaw(1), assigned_to: { id: 3, name: 'Budi' } },
            { ...issueRaw(2), assigned_to: { id: 5, name: 'Team X' } },
            { ...issueRaw(3), assigned_to: { id: 3, name: 'Budi' } }
          ],
          total_count: 3
        }
      }
    ])
    expect(await listGroupMembers(cfg, user.fn, 149, 5)).toEqual({ complete: false, members: [{ id: 3, name: 'Budi' }] })
  })

  it('task tertutup: filter status closed + sejak tanggal, ditandai closed', async () => {
    const { fn, calls } = mock([{ body: { issues: [issueRaw(7)], total_count: 1 } }])
    const out = await listMyClosedIssues(cfg, fn, 149, '2026-10-19')
    expect(out.map((i) => [i.id, i.closed])).toEqual([[7, true]])
    const q = new URL(calls[0]!.url).searchParams
    expect(q.get('status_id')).toBe('closed')
    expect(q.get('updated_on')).toBe('>=2026-10-19')
  })

  it('edit: properti dipetakan ke body issue; null mengosongkan isian', async () => {
    const { fn, calls } = mock([{ status: 204 }])
    await updateIssue(cfg, fn, 5, {
      subject: 'Baru',
      trackerId: 2,
      priorityId: 4,
      assignedToId: null,
      fixedVersionId: 9,
      dueDate: null,
      estimatedHours: 2.5,
      doneRatio: 30,
      customFields: [{ id: 7, value: 'x' }]
    })
    expect(calls).toHaveLength(1)
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      issue: {
        subject: 'Baru',
        tracker_id: 2,
        priority_id: 4,
        assigned_to_id: '',
        fixed_version_id: 9,
        due_date: '',
        estimated_hours: 2.5,
        done_ratio: 30,
        custom_fields: [{ id: 7, value: 'x' }]
      }
    })
  })

  it('catatan waktu dikirim sebagai time entry terpisah; gagalnya tidak membatalkan simpan task', async () => {
    const ok = mock([{ status: 204 }, { status: 201, body: { time_entry: { id: 1 } } }])
    await updateIssue(cfg, ok.fn, 5, { notes: 'hi', timeEntry: { hours: 1.5, activityId: 9, comments: 'c' } })
    expect(ok.calls.map((c) => c.init.method)).toEqual(['PUT', 'POST'])
    expect(new URL(ok.calls[1]!.url).pathname).toBe('/time_entries.json')
    expect(JSON.parse(String(ok.calls[1]!.init.body))).toEqual({ time_entry: { issue_id: 5, hours: 1.5, activity_id: 9, comments: 'c' } })

    const half = mock([{ status: 204 }, { status: 422, body: { errors: ['Activity cannot be blank'] } }])
    const r = await updateIssue(cfg, half.fn, 5, { notes: 'hi', timeEntry: { hours: 1, activityId: 9 } })
    expect(r.timeError).toContain('Activity')
  })

  it('lampiran: berkas diunggah ke /uploads.json lalu tokennya dilampirkan ke task', async () => {
    const { fn, calls } = mock([{ status: 201, body: { upload: { token: '7.abc' } } }, { status: 204 }])
    const data = new Uint8Array([137, 80, 78, 71])
    await updateIssue(cfg, fn, 5, { notes: '!gambar.png!', uploads: [{ filename: 'gambar.png', contentType: 'image/png', data }] })
    expect(calls.map((c) => c.init.method)).toEqual(['POST', 'PUT'])
    const up = new URL(calls[0]!.url)
    expect(up.pathname).toBe('/uploads.json')
    expect(up.searchParams.get('filename')).toBe('gambar.png')
    expect((calls[0]!.init.headers as Record<string, string>)['Content-Type']).toBe('application/octet-stream')
    expect(calls[0]!.init.body).toBe(data)
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({
      issue: { notes: '!gambar.png!', uploads: [{ token: '7.abc', filename: 'gambar.png', content_type: 'image/png' }] }
    })
  })

  it('lampiran: unggahan ditolak membatalkan simpan task', async () => {
    const { fn, calls } = mock([{ status: 422, body: { errors: ['This file cannot be uploaded because it exceeds the maximum allowed file size (5 MB)'] } }])
    await expect(updateIssue(cfg, fn, 5, { notes: 'x', uploads: [{ filename: 'a.png', contentType: 'image/png', data: new Uint8Array([1]) }] })).rejects.toThrow(
      /a\.png.*maximum allowed/
    )
    expect(calls).toHaveLength(1)
  })

  it('meta: bagian yang ditolak (403) menjadi kosong, bukan gagal total', async () => {
    const fn: FetchFn = async (url) => {
      const p = new URL(url).pathname
      if (p === '/trackers.json') return new Response(JSON.stringify({ trackers: [{ id: 1, name: 'Bug Fix' }] }), { status: 200 })
      if (p === '/custom_fields.json') return new Response('', { status: 403 })
      if (p.endsWith('/memberships.json'))
        return new Response(JSON.stringify({ memberships: [{ user: { id: 3, name: 'B  C' } }, { group: { id: 2, name: 'Team' } }], total_count: 2 }), {
          status: 200
        })
      return new Response(JSON.stringify({}), { status: 200 })
    }
    const m = await getIssueMeta(cfg, fn, 140)
    expect(m.trackers).toEqual([{ id: 1, name: 'Bug Fix' }])
    expect(m.fieldDefs).toBeNull()
    expect(m.users.map((u) => u.name)).toEqual(['B C', 'Team'])
    expect(m.versions).toEqual([])
  })

  it('unduh lampiran: metadata dulu, lalu isi dengan API key; origin lain ditolak', async () => {
    const calls: string[] = []
    const keys: (string | undefined)[] = []
    const fn: FetchFn = async (url, init) => {
      calls.push(new URL(url).pathname)
      keys.push((init?.headers as Record<string, string> | undefined)?.['X-Redmine-API-Key'])
      if (url.endsWith('/attachments/9.json')) {
        return new Response(
          JSON.stringify({
            attachment: {
              id: 9,
              filename: 'a.png',
              content_type: 'image/png',
              filesize: 3,
              content_url: 'https://redmine.example.id/attachments/download/9/a.png'
            }
          }),
          { status: 200 }
        )
      }
      return new Response(new Uint8Array([1, 2, 3]), { status: 200 })
    }
    const f = await downloadAttachment(cfg, fn, 9, 1000)
    expect([...f.data]).toEqual([1, 2, 3])
    expect(f.filename).toBe('a.png')
    expect(calls).toEqual(['/attachments/9.json', '/attachments/download/9/a.png'])
    expect(keys).toEqual(['KEY123', 'KEY123'])

    const evil: FetchFn = async () =>
      new Response(JSON.stringify({ attachment: { id: 1, filename: 'x', filesize: 1, content_url: 'https://evil.example.com/x' } }), { status: 200 })
    await expect(downloadAttachment(cfg, evil, 1, 1000)).rejects.toThrow(/bukan milik server/)

    const big: FetchFn = async () =>
      new Response(JSON.stringify({ attachment: { id: 1, filename: 'x', filesize: 5000, content_url: 'https://redmine.example.id/x' } }), { status: 200 })
    await expect(downloadAttachment(cfg, big, 1, 1000)).rejects.toThrow(/terlalu besar/)
  })

  it('memetakan status HTTP ke kode galat', async () => {
    expect(await code(getCurrentUser(cfg, mock([{ status: 401 }]).fn))).toBe('AUTH')
    expect(await code(getCurrentUser(cfg, mock([{ status: 403 }]).fn))).toBe('HTTP')
    expect(await code(getCurrentUser(cfg, mock([{ status: 500 }]).fn))).toBe('HTTP')
    const down: FetchFn = () => Promise.reject(new TypeError('fetch failed'))
    expect(await code(getCurrentUser(cfg, down))).toBe('NETWORK')
  })

  it('422 mengembalikan pesan validasi Redmine apa adanya', async () => {
    const { fn } = mock([{ status: 422, body: { errors: ['Tanggal Deploy tidak boleh kosong', 'Jam Deploy tidak valid'] } }])
    const err = await updateIssue(cfg, fn, 5, { statusId: 8 }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(AppError)
    expect((err as AppError).code).toBe('REJECTED')
    expect((err as AppError).message).toBe('Tanggal Deploy tidak boleh kosong; Jam Deploy tidak valid')
  })

  it('update: PUT dengan body issue; tanpa perubahan ditolak sebelum request', async () => {
    const { fn, calls } = mock([{ status: 204 }])
    await updateIssue(cfg, fn, 5, { notes: 'siap', statusId: 17, customFields: [{ id: 17, value: '2026-11-17' }] })
    expect(calls[0]!.init.method).toBe('PUT')
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({
      issue: { notes: 'siap', status_id: 17, custom_fields: [{ id: 17, value: '2026-11-17' }] }
    })
    const none = mock([{ status: 204 }])
    expect(await code(updateIssue(cfg, none.fn, 5, { notes: '   ' }))).toBe('INVALID')
    expect(none.calls).toHaveLength(0)
  })

  it('detail task memuat journals dan allowed_statuses', async () => {
    const { fn, calls } = mock([
      {
        body: {
          issue: {
            ...issueRaw(7),
            journals: [{ id: 1, user: { id: 5, name: 'QA' }, notes: 'ok', created_on: '2026-11-17T01:00:00Z', details: [] }],
            allowed_statuses: [{ id: 2, name: 'In Progress', is_closed: false }]
          }
        }
      }
    ])
    const d = await getIssue(cfg, fn, 7, 149, [])
    expect(d.issue.id).toBe(7)
    expect(d.journals[0]!.notes).toBe('ok')
    expect(d.allowedStatuses).toEqual([{ id: 2, name: 'In Progress', closed: false }])
    expect(new URL(calls[0]!.url).searchParams.get('include')).toBe('journals,allowed_statuses,attachments,relations,children')
  })
})
