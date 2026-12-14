import { ArrowRight, BarChart3, CalendarClock, ChartBar, Lock, LockOpen, RefreshCw, Settings, ShieldCheck } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { Bucket } from '../../shared/redmine'
import { isReadyEntry } from '../lib/hosts'
import { computeKpis } from '../lib/data'
import { fmtPts, useDayPoints } from '../lib/points'
import { deploysOn, slaOver, slaWarn, sortRows, type TaskRow } from '../lib/tasks'
import { PointsDialog } from './PointsDialog'
import { TaskListDialog, type TaskList } from './TaskListDialog'
import { useTaskRows, useToday } from '../lib/useTaskRows'
import { usePointReport } from '../reportStore'
import { useRm } from '../rmStore'
import { useStore } from '../store'
import { fmtDateTime, fmtDue, fmtTime, Kpi, SlaCell, trackerClass } from './taskBits'
import { TaskNo } from './TaskNo'

const greeting = (h: number) => (h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 18 ? 'Selamat sore' : 'Selamat malam')

// Urutan "perlu tindakan": lewat SLA, lewat jatuh tempo, SLA hampir habis, jatuh tempo hari ini, lalu sisanya.
const urgency = (r: TaskRow) => (slaOver(r) ? 0 : r.overdue ? 1 : slaWarn(r) ? 2 : r.dueToday ? 3 : 4)

const MAX_ACTION = 8

// Halaman awal: ringkasan task & SLA, jadwal deploy, dan status sumber data/vault, dengan pintasan ke menu lain.
export function HomeView() {
  const rmSettings = useRm((s) => s.settings)
  const snapshot = useRm((s) => s.snapshot)
  const rmState = useRm((s) => s.state)
  const refreshing = useRm((s) => s.refreshing)
  const { setMode, setBucket, openTask, refresh, openSettings: openRmSettings } = useRm.getState()
  const dataset = useStore((s) => s.dataset)
  const syncing = useStore((s) => s.syncing)
  const syncError = useStore((s) => s.syncError)
  const vault = useStore((s) => s.vault)
  const entries = useStore((s) => s.entries)
  const { sync, openVault, setView, openSettings } = useStore.getState()
  const rows = useTaskRows()
  const today = useToday()

  const items = useMemo(() => dataset?.items ?? [], [dataset])
  const kpis = useMemo(() => computeKpis(items), [items])
  const serverCount = useMemo(() => new Set(items.map((i) => i.server).filter(Boolean)).size, [items])
  const readyHosts = useMemo(() => Object.values(entries).filter((e) => isReadyEntry(e)).length, [entries])

  const configured = !!rmState?.configured
  const slaOn = !!rmSettings?.sla.enabled
  const mine = rows.filter((r) => r.bucket === 'mine')
  // Task tim yang dipantau dan masih di antrean tim itu (belum diambil anggota).
  const queue = rows.filter((r) => r.bucket === 'watch' && r.issue.assignedTo?.id === r.issue.watch?.id)
  const overdue = mine.filter((r) => r.overdue).length
  const dueToday = mine.filter((r) => r.dueToday).length
  const over = mine.filter(slaOver).length
  const warn = mine.filter(slaWarn).length
  const action = sortRows(mine)
    .map((r, i) => ({ r, i }))
    .sort((a, b) => urgency(a.r) - urgency(b.r) || a.i - b.i)
    .map((x) => x.r)
  const deploys = deploysOn(rows, today).sort((a, b) => a.issue.deployTime.localeCompare(b.issue.deployTime))
  // Poin hari ini menurut pembagian harian (kapasitas per hari; kelebihan dibawa ke hari kerja berikutnya).
  const days = useDayPoints(rows, rmSettings?.sla)
  const todayPts = days.get(today)
  const donePoints = todayPts?.done ?? 0
  const totalPoints = todayPts?.total ?? 0
  const cap = rmSettings?.sla.pointsPerDay ?? 8
  const [pointsOpen, setPointsOpen] = useState(false)
  const [list, setList] = useState<TaskList | null>(null)

  const goTasks = (b: Bucket = 'mine') => {
    setBucket(b)
    setMode('tasks')
  }
  const now = new Date()
  const name = snapshot?.me.name.split(' ')[0]

  return (
    <div className="home">
      <section className="home-hero">
        <div>
          <h2>
            {greeting(now.getHours())}
            {name ? `, ${name}` : ''}
          </h2>
          <p className="muted">{new Intl.DateTimeFormat('id-ID', { dateStyle: 'full' }).format(now)}</p>
        </div>
      </section>

      <section className="kpi-grid">
        {configured ? (
          <>
            <Kpi
              title="Tugas Saya"
              value={mine.length}
              sub={`Semua tanggal · ${dueToday} jatuh tempo hari ini · ${overdue} lewat`}
              color={overdue > 0 ? 'var(--err-text)' : 'var(--accent-blue)'}
              onClick={() => setList({ title: 'Tugas Saya', sub: 'Semua tanggal · urut lewat SLA, lewat jatuh tempo, SLA hampir habis, jatuh tempo hari ini', groups: [{ rows: action }] })}
              hint="Lihat daftar task giliran saya"
            />
            {slaOn && (
              <Kpi
                title="Lewat SLA"
                value={over}
                sub={`Tahap berjalan peran saya · ${warn} hampir habis`}
                color={over > 0 ? 'var(--err-text)' : warn > 0 ? 'var(--accent-amber)' : 'var(--accent-green)'}
                onClick={() =>
                  setList({
                    title: 'Lewat SLA',
                    sub: 'Tahap berjalan peran saya',
                    groups: [
                      { label: 'Lewat SLA', rows: sortRows(mine.filter(slaOver)) },
                      { label: 'Hampir habis', rows: sortRows(mine.filter(slaWarn)) }
                    ]
                  })
                }
                hint="Lihat task yang lewat atau hampir habis SLA-nya"
              />
            )}
            <Kpi
              title="Poin Hari Ini"
              value={`${fmtPts(donePoints)}/${fmtPts(totalPoints)}`}
              sub={`Selesai / total · kapasitas ${fmtPts(cap)} · ${todayPts?.slices.length ?? 0} task`}
              color="var(--accent-purple)"
              onClick={() => setPointsOpen(true)}
              hint="Lihat task yang masuk poin hari ini"
            />
            <Kpi
              title="Deploy Hari Ini"
              value={deploys.length}
              sub={deploys[0] ? `Berikutnya ${fmtTime(deploys[0].issue.deployTime) || '-'}` : 'Tidak ada jadwal'}
              color="var(--accent-amber)"
              onClick={() => setList({ title: 'Deploy Hari Ini', sub: 'Urut jam deploy', groups: [{ rows: deploys }], meta: 'deploy' })}
              hint="Lihat task yang dijadwalkan deploy hari ini"
            />
          </>
        ) : (
          <Kpi
            title="Task Redmine"
            value="-"
            sub="Redmine belum diatur"
            color="var(--muted)"
            onClick={() => openRmSettings(true)}
            hint="Atur URL dan API key Redmine"
          />
        )}
        <Kpi
          title="Titik Daerah"
          value={kpis.totalDaerah}
          sub={`${kpis.totalProduk} produk · ${serverCount} server`}
          color="var(--accent-green)"
          onClick={() => setMode('servers')}
          hint="Buka katalog server"
        />
      </section>

      <div className="home-grid">
        <section className="panel home-actions">
          <header className="panel-head">
            <h3>Perlu tindakan</h3>
            <span className="spacer" />
            {configured && (
              <button className="link-btn" onClick={() => goTasks('mine')}>
                Semua task <ArrowRight />
              </button>
            )}
          </header>
          {!configured ? (
            <div className="panel-empty">
              <p className="muted">Hubungkan Redmine untuk melihat task dan SLA Anda.</p>
              <button className="primary" onClick={() => openRmSettings(true)}>
                <Settings /> Atur Redmine
              </button>
            </div>
          ) : action.length === 0 ? (
            <div className="panel-empty">
              <ShieldCheck className="big-ok" />
              <p className="muted">Tidak ada task giliran Anda saat ini.</p>
            </div>
          ) : (
            <ul className="action-list">
              {action.slice(0, MAX_ACTION).map((r) => (
                <li key={r.issue.id}>
                  <button className="action-item" onClick={() => openTask(r.issue.id)} title={r.issue.subject}>
                    <TaskNo id={r.issue.id} className="mono muted" />
                    <span className="action-main">
                      <span className="action-subject">{r.issue.subject}</span>
                      <span className="muted small">
                        {r.issue.projectName} · <span className={`badge ${trackerClass(r.issue.tracker)}`}>{r.issue.tracker}</span>{' '}
                        <span className="badge badge-version">{r.issue.status.name}</span>
                      </span>
                    </span>
                    <span className="action-meta">
                      {slaOn && <SlaCell row={r} s={rmSettings?.sla} />}
                      <span className={`small ${r.overdue ? 'due-over' : r.dueToday ? 'due-today' : 'muted'}`}>Due {fmtDue(r.issue.dueDate)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {configured && (action.length > MAX_ACTION || queue.length > 0) && (
            <footer className="panel-foot muted small">
              {action.length > MAX_ACTION && <span>+{action.length - MAX_ACTION} task lain. </span>}
              {queue.length > 0 && (
                <button className="link-btn" onClick={() => goTasks('watch')}>
                  {queue.length} task tim yang dipantau belum diambil <ArrowRight />
                </button>
              )}
            </footer>
          )}
        </section>

        <div className="home-side">
          <section className="panel">
            <header className="panel-head">
              <h3 className="with-icon">
                <CalendarClock /> Deploy hari ini
              </h3>
            </header>
            {deploys.length === 0 ? (
              <p className="muted small panel-pad">Tidak ada jadwal deploy hari ini.</p>
            ) : (
              <ul className="deploy-list">
                {deploys.slice(0, 6).map((r) => (
                  <li key={r.issue.id}>
                    <button className="action-item" onClick={() => openTask(r.issue.id)} title={r.issue.subject}>
                      <span className="mono deploy-time">{fmtTime(r.issue.deployTime) || '-'}</span>
                      <span className="action-main">
                        <span className="action-subject">
                          <TaskNo id={r.issue.id} /> {r.issue.subject}
                        </span>
                        <span className="muted small">{r.issue.projectName}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel">
            <header className="panel-head">
              <h3>Status</h3>
            </header>
            <ul className="status-list">
              <li>
                <span className={`dot ${syncError ? 'bad' : dataset ? 'ok' : ''}`} />
                <span className="status-main">
                  <b>Data server</b>
                  <span className="muted small">
                    {syncError ? syncError.message : dataset ? `Sinkron ${fmtDateTime(dataset.syncedAt)}` : 'Belum pernah sinkron'}
                  </span>
                </span>
                <button onClick={() => void sync()} disabled={syncing} title="Sinkron data server">
                  <RefreshCw className={syncing ? 'spin' : ''} />
                </button>
              </li>
              <li>
                <span className={`dot ${rmState?.lastError ? 'bad' : snapshot ? 'ok' : ''}`} />
                <span className="status-main">
                  <b>Redmine</b>
                  <span className="muted small">
                    {!configured
                      ? 'Belum diatur'
                      : rmState?.lastError
                        ? rmState.lastError.message
                        : snapshot
                          ? `Diperbarui ${fmtDateTime(snapshot.syncedAt)}`
                          : 'Belum pernah sinkron'}
                  </span>
                </span>
                <button onClick={() => void refresh()} disabled={!configured || refreshing || !!rmState?.polling} title="Segarkan task">
                  <RefreshCw className={refreshing || rmState?.polling ? 'spin' : ''} />
                </button>
              </li>
              <li>
                <span className={`dot ${vault?.unlocked ? 'ok' : ''}`} />
                <span className="status-main">
                  <b>Vault SSH</b>
                  <span className="muted small">
                    {!vault?.exists ? 'Belum dibuat' : vault.unlocked ? `Terbuka · ${readyHosts} kredensial siap` : 'Terkunci'}
                  </span>
                </span>
                <button onClick={openVault} title={vault?.unlocked ? 'Kelola vault' : 'Buka vault'}>
                  {vault?.unlocked ? <LockOpen /> : <Lock />}
                </button>
              </li>
            </ul>
          </section>

          <section className="panel">
            <header className="panel-head">
              <h3>Pintasan</h3>
            </header>
            <div className="shortcuts">
              <button onClick={() => (usePointReport.getState().setTab('sla'), setMode('report'))}>
                <BarChart3 /> Laporan SLA
              </button>
              <button onClick={() => (usePointReport.getState().setTab('points'), setMode('report'))}>
                <BarChart3 /> Laporan Poin
              </button>
              <button
                onClick={() => {
                  setView('stats')
                  setMode('servers')
                }}
              >
                <ChartBar /> Statistik server
              </button>
              <button onClick={() => openSettings(true, 'task')}>
                <Settings /> Aturan SLA
              </button>
            </div>
          </section>
        </div>
      </div>
      {list && <TaskListDialog list={list} onClose={() => setList(null)} />}
      {pointsOpen && <PointsDialog days={days} date={today} today={today} onClose={() => setPointsOpen(false)} />}
    </div>
  )
}
