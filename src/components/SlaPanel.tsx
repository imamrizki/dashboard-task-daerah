import { evaluateSla, fmtMinutes, queueByIssue, ROLE_LABEL, slaBadge, slaKind, workMinutes, type SlaStage } from '../../shared/sla'
import type { RmIssueDetail } from '../../shared/types'
import { useNow } from '../lib/useTaskRows'
import { useRm } from '../rmStore'
import { CopyTaskLink } from './TaskNo'

const fmtDate = (iso: string) => new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: '2-digit' }).format(new Date(iso))
const fmtClock = (iso: string) => new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

// Status satu tahapan dalam satu badge.
function stageStatus(x: SlaStage, now: number): { text: string; cls: string } | null {
  if (x.over) return x.mine ? { text: 'Lewat', cls: 'badge-bad' } : { text: 'Lewat · tim lain', cls: 'badge-warn' }
  if (x.skipped) return { text: 'Dilewati', cls: 'badge-colo' }
  if (x.unscheduled) return { text: x.end === null ? 'Belum dijadwalkan' : 'Tanpa jadwal', cls: 'badge-colo' }
  if (x.end === null) {
    if (x.scheduled && Date.parse(x.scheduled) > now) return { text: 'Terjadwal', cls: 'badge-colo' }
    if (x.queued) return { text: 'Antre', cls: 'badge-colo' }
    if (x.paused) return { text: 'Jeda', cls: 'badge-colo' }
    return { text: 'Berjalan', cls: 'badge-version' }
  }
  return x.limit !== null ? { text: 'OK', cls: 'badge-ok' } : null
}

// Linimasa tahapan SLA satu task: durasi aktual (menit kerja) dibanding batas pedoman, per siklus,
// lengkap dengan penanggung jawab tiap tahapan agar pelanggaran tim lain bisa dibedakan dari pelanggaran saya.
export function SlaPanel({ detail }: { detail: RmIssueDetail }) {
  const s = useRm((x) => x.settings?.sla)
  const snapshot = useRm((x) => x.snapshot)
  const openTask = useRm((x) => x.openTask)
  const now = useNow()
  if (!s?.enabled || !slaKind(detail.issue.tracker)) return null
  // Antrean dihitung bersama task saya yang lain; task ini memakai riwayat terbaru dari detail.
  const queue =
    s.queueOne && snapshot
      ? queueByIssue(
          [{ ...detail.issue, log: detail.log }, ...snapshot.issues.filter((i) => i.id !== detail.issue.id), ...(snapshot.past ?? [])],
          snapshot.me.id,
          s,
          now
        ).get(detail.issue.id)
      : undefined
  const r = evaluateSla(detail.issue, detail.log, s, now, snapshot?.groupIds, queue?.intervals, snapshot?.me.id)
  if (!r) return null
  // Ringkasan penyebab antre: per task penyebab, dalam menit kerja.
  const causes = new Map<string, { cause: 'busy' | 'behind'; other: number; priority: string; min: number }>()
  for (const q of queue?.spans ?? []) {
    const k = `${q.cause}:${q.other}`
    const c = causes.get(k) ?? { cause: q.cause, other: q.other, priority: q.otherPriority, min: 0 }
    c.min += workMinutes(q.from, q.to, s)
    causes.set(k, c)
  }
  const queueList = [...causes.values()].filter((c) => c.min >= 1)
  const queueTotal = queueList.reduce((n, c) => n + c.min, 0)
  const b = slaBadge(r, s)
  const dur = (m: number | null) => (m === null ? '-' : fmtMinutes(m, s))
  const others = r.breaches - r.myBreaches
  const myRoles = s.myRoles.map((x) => ROLE_LABEL[x]).join(', ') || 'peran belum dipilih'
  const multiCycle = r.stages.some((x) => x.cycle > 1)
  // Support/Bug Fix: pedoman berhenti di tahap 3, tetapi perpindahan status sesudahnya (Testing, Test Passed, Resolved, ...)
  // tetap ditampilkan sebagai informasi, tanpa batas dan tanpa pelanggaran.
  const lastEnd = !r.active && r.kind !== 'dev' ? r.stages[r.stages.length - 1]?.end : null
  const tail = lastEnd ? detail.log.filter((e) => e.field === 'status' && Date.parse(e.at) >= Date.parse(lastEnd)) : []
  const after = tail.map((e, i) => {
    const next = tail[i + 1]
    return { from: e.to, to: next?.to ?? null, start: e.at, end: next?.at ?? null, by: next?.by ?? '' }
  })
  // Status terakhir yang sudah selesai (Resolved/Closed/Rejected/Deployed) tidak perlu baris "→ sekarang".
  if (after.length > 0 && after[after.length - 1]!.to === null && /resolved|closed|rejected|deployed/i.test(after[after.length - 1]!.from)) after.pop()

  return (
    <section className={`sla-panel rm-box sla-tone-${b.cls === 'badge-bad' ? 'bad' : b.cls === 'badge-warn' ? 'warn' : b.cls === 'badge-ok' ? 'ok' : 'info'}`}>
      <header className="sla-head">
        <h3>SLA · {r.category.label}</h3>
        <span className={`badge ${b.cls}`} title={b.title}>
          {b.text}
        </span>
      </header>

      <div className="sla-stats">
        <div className={`sla-stat ${r.myBreaches > 0 ? 'bad' : 'ok'}`}>
          <span className="sla-stat-label">Pelanggaran saya</span>
          <b>{r.myBreaches}</b>
          <span className="sla-stat-sub">{myRoles}</span>
        </div>
        <div className={`sla-stat ${others > 0 ? 'warn' : ''}`}>
          <span className="sla-stat-label">Pelanggaran tim lain</span>
          <b>{others}</b>
          <span className="sla-stat-sub">tidak dihitung ke saya</span>
        </div>
        <div className="sla-stat">
          <span className="sla-stat-label">Total pengerjaan</span>
          <b>{dur(r.workMinutes)}</b>
          <span className="sla-stat-sub">{r.category.basis}</span>
        </div>
      </div>

      {queueList.length > 0 && (
        <div className="sla-queue">
          <div>
            <b>Waktu antre tidak dihitung: {fmtMinutes(queueTotal, s)}</b>
            <span className="muted small"> · kerjakan satu per satu, task ini {detail.issue.priority.name}</span>
          </div>
          <ul>
            {queueList.map((c) => (
              <li key={`${c.cause}:${c.other}`}>
                <span className="sla-queue-min">{fmtMinutes(c.min, s)}</span>
                {c.cause === 'busy' ? 'sedang mengerjakan ' : 'menunggu giliran setelah '}
                <button className="link-btn" onClick={() => openTask(c.other)}>
                  #{c.other}
                </button>
                <CopyTaskLink id={c.other} />{' '}
                <span className="muted">({c.priority})</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="table-wrap">
        <table className="sla-table">
          <thead>
            <tr>
              <th>Tahap</th>
              <th>PIC</th>
              <th>Waktu</th>
              <th>Durasi / batas</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {r.stages.map((x, i) => {
              const st = stageStatus(x, now)
              const pct = x.limit ? Math.min(100, (x.minutes / x.limit) * 100) : 0
              const tone = x.over ? (x.mine ? 'bad' : 'warn') : x.limit && x.minutes >= x.limit * 0.8 ? 'warn' : 'ok'
              const sameDay = x.end && fmtDate(x.end) === fmtDate(x.start)
              return (
                <tr key={i} className={[x.over && x.mine ? 'sla-over' : '', x.end === null ? 'sla-active' : '', x.mine ? '' : 'sla-other'].join(' ').trim() || undefined}>
                  <td>
                    <div className="sla-stage">
                      <span className="sla-no">{x.no}</span>
                      <span>
                        {x.label}
                        {multiCycle && <span className="muted small"> · siklus {x.cycle}</span>}
                      </span>
                    </div>
                  </td>
                  <td className="nowrap">
                    <span className={`badge ${x.mine ? 'badge-version' : 'badge-colo'}`}>{x.mine ? `${ROLE_LABEL[x.role]} (saya)` : ROLE_LABEL[x.role]}</span>
                  </td>
                  <td className="nowrap">
                    <div>
                      <span className="muted">{fmtDate(x.start)}</span> {fmtClock(x.start)} → {x.end ? (sameDay ? fmtClock(x.end) : `${fmtDate(x.end)} ${fmtClock(x.end)}`) : <i className="muted">sekarang</i>}
                    </div>
                    {x.by && <div className="muted small">oleh {x.by}</div>}
                  </td>
                  <td className="nowrap sla-dur">
                    <div>
                      <b>{x.skipped ? 'dilewati' : dur(x.minutes)}</b>
                      <span className="muted"> / {x.limit === null ? 'tanpa batas' : fmtMinutes(x.limit, s)}</span>
                    </div>
                    {x.limit !== null && !x.skipped && (
                      <div className={`sla-bar ${tone}`}>
                        <span style={{ width: `${pct}%` }} />
                      </div>
                    )}
                    {x.unscheduled ? (
                      <div className="muted small">tidak dihitung: Tanggal/Jam Deploy belum diisi</div>
                    ) : (
                      x.excluded >= 1 && <div className="muted small">{fmtMinutes(x.excluded, s)} tidak dihitung (jeda/antre/belum di tangan saya)</div>
                    )}
                  </td>
                  <td className="nowrap">{st && <span className={`badge ${st.cls}`}>{st.text}</span>}</td>
                </tr>
              )
            })}
            {after.length > 0 && (
              <tr className="sla-section">
                <td colSpan={5}>Sesudah tahap SLA · tidak diatur pedoman {r.category.label}, hanya informasi</td>
              </tr>
            )}
            {after.map((x) => (
              <tr key={x.start + x.from} className="sla-info">
                <td>
                  <div className="sla-stage">
                    <span className="sla-no">·</span>
                    <span>
                      {x.from} → {x.to ?? '…'}
                    </span>
                  </div>
                </td>
                <td />
                <td className="nowrap">
                  <div>
                    <span className="muted">{fmtDate(x.start)}</span> {fmtClock(x.start)} →{' '}
                    {x.end ? (fmtDate(x.end) === fmtDate(x.start) ? fmtClock(x.end) : `${fmtDate(x.end)} ${fmtClock(x.end)}`) : <i className="muted">sekarang</i>}
                  </div>
                  {x.by && <div className="muted small">oleh {x.by}</div>}
                </td>
                <td className="nowrap">
                  <b>{fmtMinutes(workMinutes(Date.parse(x.start), x.end ? Date.parse(x.end) : now, s), s)}</b>
                  <span className="muted"> / tanpa batas</span>
                </td>
                <td className="nowrap">{x.end ? null : <span className="badge badge-colo">Berjalan</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <details className="sla-help">
        <summary>Cara menghitung</summary>
        <ul>
          <li>
            Durasi memakai waktu kerja ({s.workStart}–{s.workEnd}
            {s.breakStart ? `, istirahat ${s.breakStart}–${s.breakEnd}` : ''}); waktu di status jeda tidak dihitung.
          </li>
          {s.queueOne && (
            <li>
              Kerjakan satu per satu: task menunggu tidak dihitung selama ada task lain In Progress dengan prioritas sama atau lebih tinggi (sebatas
              estimasinya), atau ada task menunggu yang lebih didahulukan.
            </li>
          )}
          <li>Test-Passed → Deployed dihitung sejak Tanggal/Jam Deploy (jam "Bebas" = sampai akhir jam kerja hari itu); selama jadwal deploy belum diisi tahapan ini tidak dihitung.</li>
          <li>"oleh" = pengguna yang memindahkan status penutup tahapan.</li>
          <li>Assigned → In Progress dihitung sejak task di-assign ke saya; menit saat task masih di orang lain/grup tidak dibebankan ke saya. Task yang belum pernah di-assign ke saya, atau sudah dikembalikan ke grup/orang lain, ditampilkan sebagai milik tim lain. Laporan per daerah tetap mengikuti pedoman (sejak assign pertama).</li>
          <li>Peran saya diatur di Pengaturan → Task → Aturan SLA.</li>
        </ul>
      </details>
    </section>
  )
}
