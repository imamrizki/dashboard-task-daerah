import { BarChart3, RefreshCw, Settings, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { Bucket } from '../../shared/redmine'
import { productName, statusRank } from '../../shared/redmine'
import { slaBadge, slaKind } from '../../shared/sla'
import { deploysOn, inDateRange, slaBreached, slaOver, slaWarn, sortRows, sumPoints, type TaskRow } from '../lib/tasks'
import { useTaskRows, useToday } from '../lib/useTaskRows'
import { useRm } from '../rmStore'
import { SlaReportDialog } from './SlaReportDialog'

const BUCKETS: { id: Bucket; label: string; hint: string }[] = [
  { id: 'queue', label: 'Antrean tim', hint: 'Ditugaskan ke grup Anda, belum diambil' },
  { id: 'mine', label: 'Tugas Saya', hint: 'New, In Progress, Feedback, Failed, Test-Passed, Pending: perlu tindakan Anda' },
  { id: 'waiting', label: 'Menunggu', hint: 'Ready to test, Testing, FAT, Resolved: bola di pihak lain' },
  { id: 'done', label: 'Selesai', hint: 'Deployed, Closed, Rejected' }
]

const fmtDate = (iso: string) => new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))
const fmtDue = (d: string | null) => (d ? d.split('-').reverse().join('/') : '-')
const hasDeploy = (r: TaskRow) => r.issue.deployDate.trim() !== ''
// Jam deploy: "16:00" dipotong dari "16:00:00"; teks lain (mis. "Bebas") ditampilkan apa adanya.
const fmtTime = (t: string) => (/^\d{1,2}:\d{2}/.test(t) ? t.slice(0, 5) : t.trim())
const deployKey = (r: TaskRow) => `${r.issue.deployDate} ${/^\d{1,2}:\d{2}/.test(r.issue.deployTime) ? r.issue.deployTime.padStart(5, '0') : '99:99'}`

// Warna badge tracker: Bug Fix merah, Support kuning, lainnya (Enhancement dst.) hijau.
const trackerClass = (t: string) => (/bug/i.test(t) ? 'badge-bad' : /support/i.test(t) ? 'badge-warn' : 'badge-ok')

function slaCell(r: TaskRow, s: Parameters<typeof slaBadge>[1]) {
  if (!r.sla)
    return (
      <span
        className="muted"
        title={!slaKind(r.issue.tracker) ? 'Tracker tidak diatur pedoman SLA' : 'Riwayat status belum diambil (menyusul di sinkron berikutnya)'}
      >
        -
      </span>
    )
  const b = slaBadge(r.sla, s)
  return (
    <span className={`badge ${b.cls}`} title={b.title}>
      {b.text}
    </span>
  )
}

function Kpi({ title, value, sub, color }: { title: string; value: number | string; sub: string; color: string }) {
  return (
    <div className="kpi" style={{ '--accent-c': color } as React.CSSProperties}>
      <div className="kpi-title">{title}</div>
      <div className="kpi-value">{value}</div>
      <div className="kpi-sub">{sub}</div>
    </div>
  )
}

export function TasksView() {
  const { settings, snapshot, state, refreshing, bucket, query, areaKey } = useRm()
  const { refresh, openSettings, openTask, setBucket, setQuery, setAreaKey } = useRm.getState()
  const allRows = useTaskRows()
  const today = useToday()

  // Rentang tanggal: bawaan hari ini; kosongkan kedua kolom (atau tombol "Semua tanggal") untuk menampilkan semua.
  const [reportOpen, setReportOpen] = useState(false)
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  // Satu daftar terfilter (rentang tanggal + daerah + pencarian): dipakai kartu ringkasan, jumlah di tab, dan tabel.
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return allRows.filter((r) => {
      if (!inDateRange(r.issue, 'startDate', from, to)) return false
      if (areaKey && r.key !== areaKey) return false
      if (!q) return true
      const i = r.issue
      return `${i.id} ${i.subject} ${i.projectName} ${i.status.name} ${i.product} ${i.tracker}`.toLowerCase().includes(q)
    })
  }, [allRows, from, to, areaKey, query])

  const byBucket = useMemo(() => {
    const m: Record<Bucket, TaskRow[]> = { mine: [], waiting: [], queue: [], done: [] }
    for (const r of filtered) m[r.bucket].push(r)
    return m
  }, [filtered])

  const [statusFilter, setStatusFilter] = useState<string | null>(null)
  // Hanya di tab Tugas Saya: task yang Tanggal Deploy-nya terisi.
  const [deployOnly, setDeployOnly] = useState(false)
  const deployMode = deployOnly && bucket === 'mine'
  // Semua tab: hanya task yang melanggar SLA (sama dengan angka kartu Lewat SLA).
  const [slaChip, setSlaOnly] = useState(false)
  const slaOnly = slaChip && !!settings?.sla.enabled

  const inBucket = useMemo(
    () => byBucket[bucket].filter((r) => (!deployMode || hasDeploy(r)) && (!slaOnly || slaBreached(r))),
    [byBucket, bucket, deployMode, slaOnly]
  )

  // Status yang ada di kelompok ini, urut sesuai alur kerja (New → ... → Closed), lengkap dengan jumlahnya.
  const statuses = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of inBucket) m.set(r.issue.status.name, (m.get(r.issue.status.name) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => statusRank(a[0]) - statusRank(b[0]) || a[0].localeCompare(b[0]))
  }, [inBucket])

  // Dikelompokkan per status; di dalam kelompok: jatuh tempo terdekat dulu.
  const groups = useMemo(() => {
    const active = statusFilter && statuses.some(([n]) => n === statusFilter) ? statusFilter : null
    return statuses
      .filter(([n]) => !active || n === active)
      .map(([name, count]) => ({ name, count, rows: sortRows(inBucket.filter((r) => r.issue.status.name === name)) }))
      .map((g) => (deployMode ? { ...g, rows: [...g.rows].sort((a, b) => deployKey(a).localeCompare(deployKey(b))) } : g))
  }, [inBucket, statuses, statusFilter, deployMode])
  const deployCount = byBucket.mine.filter(hasDeploy).length
  // Kartu dan tag Lewat SLA mengikuti tab aktif agar angkanya sama dengan isi tabel.
  const tabRows = byBucket[bucket]
  const slaCount = tabRows.filter(slaBreached).length
  const slaSettings = settings?.sla
  const shownCount = groups.reduce((n, g) => n + g.count, 0)

  if (!settings) return <div className="center">Memuat…</div>

  if (!state?.configured) {
    return (
      <div className="empty">
        <h3>Redmine belum diatur</h3>
        <p className="muted">
          Isi URL Redmine dan API key pribadi Anda (Redmine → My account → <b>API access key</b>, bukan Atom key).
        </p>
        <button className="primary" onClick={() => openSettings(true)}>
          <Settings /> Atur Redmine
        </button>
      </div>
    )
  }

  const mine = byBucket.mine
  const deploys = deploysOn(filtered, today)
  const nextDeploy = deploys
    .map((r) => r.issue.deployTime)
    .filter((t) => /^\d{1,2}:\d{2}/.test(t))
    .sort()[0]
  const dueToday = mine.filter((r) => r.dueToday).length
  const slaOverCount = tabRows.filter(slaOver).length
  const slaWarnCount = tabRows.filter(slaWarn).length
  const tabLabel = BUCKETS.find((b) => b.id === bucket)?.label ?? ''
  // Poin semua task milik saya (bukan antrean grup, bukan Bug Fix) yang lolos filter: selesai = Deployed/Closed, sisanya masih diproses.
  const myRows = filtered.filter((r) => r.issue.mine && !/bug/i.test(r.issue.tracker))
  const donePoints = sumPoints(myRows.filter((r) => r.bucket === 'done'))
  const totalPoints = sumPoints(myRows)
  const pointsTitle = !from && !to ? 'Poin · semua tanggal' : from === to ? (from === today ? 'Poin hari ini' : `Poin ${fmtDue(from)}`) : 'Poin periode'

  return (
    <>
      {state.lastError && (
        <div className="notice err" role="alert">
          {state.lastError.message}
          {snapshot && ' Menampilkan data tersimpan terakhir.'}
        </div>
      )}

      <section className="toolbar task-filters">
        <input
          className="search"
          type="search"
          placeholder="Cari nomor, subject, proyek, status…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Cari task"
        />
        <div className="segmented" role="tablist" aria-label="Kelompok task">
          {BUCKETS.map((b) => (
            <button
              key={b.id}
              role="tab"
              aria-selected={bucket === b.id}
              className={bucket === b.id ? 'active' : ''}
              title={b.hint}
              onClick={() => setBucket(b.id)}
            >
              {b.label} ({byBucket[b.id].length})
            </button>
          ))}
        </div>
        <div className="date-range" role="group" aria-label="Rentang Start date" title="Filter menurut Start date task">
          <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} aria-label="Start date dari" />
          <span className="muted">–</span>
          <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} aria-label="Start date sampai" />
          {from === today && to === today ? (
            <button onClick={() => (setFrom(''), setTo(''))}>Semua tanggal</button>
          ) : (
            <button onClick={() => (setFrom(today), setTo(today))}>Hari ini</button>
          )}
        </div>
        <button onClick={() => void refresh()} disabled={refreshing || state.polling}>
          <RefreshCw className={refreshing || state.polling ? 'spin' : ''} /> Segarkan
        </button>
        <button onClick={() => setReportOpen(true)} title="Laporan SLA per daerah dan ekspor Excel (Pedoman bagian 5)">
          <BarChart3 /> Laporan SLA
        </button>
        <span className="muted small">{snapshot ? `Diperbarui ${fmtDate(snapshot.syncedAt)} · ${snapshot.me.name}` : 'Belum pernah sinkron'}</span>
      </section>

      <section className="kpi-grid">
        <Kpi title="Tugas Saya" value={mine.length} sub="Perlu tindakan Anda" color="var(--accent-blue)" />
        {settings.sla.enabled && (
          <Kpi
            title={`Lewat SLA · ${tabLabel}`}
            value={slaCount}
            sub={`${slaOverCount} tahap berjalan lewat · ${slaWarnCount} hampir habis`}
            color="var(--err-text)"
          />
        )}
        <Kpi title="Jatuh tempo hari ini" value={dueToday} sub="Belum Ready to test" color="var(--accent-amber)" />
        <Kpi
          title="Jadwal deploy"
          value={deploys.length}
          sub={deploys.length === 0 ? 'Tidak ada jadwal hari ini' : nextDeploy ? `Hari ini · terdekat ${nextDeploy.slice(0, 5)}` : 'Hari ini · jam bebas'}
          color="var(--accent-purple)"
        />
        <Kpi
          title={pointsTitle}
          value={totalPoints}
          sub={`Selesai ${donePoints} · proses ${totalPoints - donePoints} · ${myRows.length} task`}
          color="var(--accent-green)"
        />
      </section>

      {areaKey && (
        <div className="chips">
          <span className="chip">
            Filter daerah/produk: <b>{areaKey.replace('|', ' · ')}</b>
            <button className="icon-btn" onClick={() => setAreaKey(null)} title="Hapus filter" aria-label="Hapus filter daerah">
              <X />
            </button>
          </span>
        </div>
      )}

      {(statuses.length > 0 || deployMode || slaOnly) && (
        <div className="status-chips" role="group" aria-label="Filter status">
          <button className={`chip-btn ${statusFilter === null ? 'active' : ''}`} onClick={() => setStatusFilter(null)}>
            Semua ({inBucket.length})
          </button>
          {bucket === 'mine' && (
            <button
              className={`chip-btn ${deployOnly ? 'active' : ''}`}
              aria-pressed={deployOnly}
              title="Task dengan Tanggal Deploy terisi, diurutkan menurut tanggal dan jam deploy"
              onClick={() => setDeployOnly(!deployOnly)}
            >
              Jadwal Deploy ({deployCount})
            </button>
          )}
          {settings.sla.enabled && (
            <button
              className={`chip-btn ${slaOnly ? 'active' : ''}`}
              aria-pressed={slaOnly}
              title="Task dengan minimal satu tahapan melebihi batas SLA"
              onClick={() => setSlaOnly(!slaOnly)}
            >
              Lewat SLA ({slaCount})
            </button>
          )}
          {statuses.map(([name, count]) => (
            <button
              key={name}
              className={`chip-btn ${statusFilter === name ? 'active' : ''}`}
              onClick={() => setStatusFilter(statusFilter === name ? null : name)}
            >
              {name} ({count})
            </button>
          ))}
        </div>
      )}

      {shownCount === 0 ? (
        <div className="empty">
          <h3>{snapshot ? 'Tidak ada task di kelompok ini' : state.polling ? 'Mengambil task…' : 'Belum ada data'}</h3>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="task-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Proyek</th>
                <th>Tracker</th>
                <th>Subject</th>
                <th>Produk</th>
                <th>Status</th>
                {settings.sla.enabled && <th>SLA</th>}
                <th>Prioritas</th>
                <th>Due</th>
                {deployMode && <th>Deploy</th>}
                <th>%</th>
                <th>Poin</th>
              </tr>
            </thead>
            {groups.map((g) => (
              <tbody key={g.name}>
                <tr className="group-row">
                  <td colSpan={10 + (deployMode ? 1 : 0) + (settings.sla.enabled ? 1 : 0)}>
                    <span className="badge badge-version">{g.name}</span> <span className="muted small">{g.count} task</span>
                  </td>
                </tr>
                {g.rows.map((r) => {
                  const i = r.issue
                  return (
                    <tr key={i.id} className="clickable" onClick={() => openTask(i.id)}>
                      <td className="mono">{i.id}</td>
                      <td>
                        {i.projectName}
                        {!r.area && (
                          <span className="badge badge-warn" title="Belum terpetakan ke daerah">
                            ?
                          </span>
                        )}
                      </td>
                      <td className="nowrap">
                        <span className={`badge ${trackerClass(i.tracker)}`}>{i.tracker || '-'}</span>
                      </td>
                      <td className="subject" title={i.subject}>
                        {i.subject}
                      </td>
                      <td>{productName(i.product) || '-'}</td>
                      <td>
                        <span className="badge badge-version">{i.status.name}</span>
                      </td>
                      {settings.sla.enabled && <td className="nowrap">{slaCell(r, slaSettings)}</td>}
                      <td>
                        <span className={`badge ${/^(urgent|immediate)$/i.test(i.priority.name) ? 'badge-bad' : 'badge-colo'}`}>{i.priority.name}</span>
                      </td>
                      <td className={r.overdue ? 'due-over' : r.dueToday ? 'due-today' : ''}>{fmtDue(i.dueDate)}</td>
                      {deployMode && (
                        <td className="mono" title="Tanggal dan jam deploy">
                          {fmtDue(i.deployDate)} {fmtTime(i.deployTime)}
                        </td>
                      )}
                      <td>{i.doneRatio}</td>
                      <td>{i.points || '-'}</td>
                    </tr>
                  )
                })}
              </tbody>
            ))}
          </table>
        </div>
      )}
      {reportOpen && <SlaReportDialog onClose={() => setReportOpen(false)} />}
    </>
  )
}
