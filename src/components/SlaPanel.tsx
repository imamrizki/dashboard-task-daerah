import { busyByIssue, evaluateSla, fmtMinutes, ROLE_LABEL, slaBadge, slaKind } from '../../shared/sla'
import type { RmIssueDetail } from '../../shared/types'
import { useNow } from '../lib/useTaskRows'
import { useRm } from '../rmStore'

const fmtAt = (iso: string) => new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

// Linimasa tahapan SLA satu task: durasi aktual (menit kerja) dibanding batas pedoman, per siklus,
// lengkap dengan penanggung jawab tiap tahapan agar pelanggaran tim lain bisa dibedakan dari pelanggaran saya.
export function SlaPanel({ detail }: { detail: RmIssueDetail }) {
  const s = useRm((x) => x.settings?.sla)
  const snapshot = useRm((x) => x.snapshot)
  const now = useNow()
  if (!s?.enabled || !slaKind(detail.issue.tracker)) return null
  const r = evaluateSla(
    detail.issue,
    detail.log,
    s,
    now,
    snapshot?.groupIds,
    s.queueOne && snapshot
      ? busyByIssue([...snapshot.issues.filter((i) => i.id !== detail.issue.id), { ...detail.issue, log: detail.log }], now).get(detail.issue.id)
      : undefined
  )
  if (!r) return null
  const b = slaBadge(r, s)
  const dur = (m: number | null) => (m === null ? '-' : fmtMinutes(m, s))
  const others = r.breaches - r.myBreaches
  const myRoles = s.myRoles.map((x) => ROLE_LABEL[x]).join(', ') || 'belum dipilih'

  return (
    <section className="sla-panel">
      <h3>
        SLA · {r.category.label} <span className={`badge ${b.cls}`}>{b.text}</span>
      </h3>
      <p className="small">
        Pelanggaran saya ({myRoles}): <b className={r.myBreaches > 0 ? 'text-bad' : undefined}>{r.myBreaches}</b> · pelanggaran tim lain: <b>{others}</b>
      </p>
      <p className="muted small">
        Dasar kategori: {r.category.basis} · Assign Time {r.assignTime ? fmtAt(r.assignTime) : '-'} · Deploy {r.deployTime ? fmtAt(r.deployTime) : '-'} · Test
        Failed {r.testFailed}× · Total waktu {dur(r.totalMinutes)} · Total pengerjaan {dur(r.workMinutes)}
      </p>
      <div className="table-wrap">
        <table className="sla-table">
          <thead>
            <tr>
              <th>Tahap</th>
              <th>PIC</th>
              <th>Siklus</th>
              <th>Mulai</th>
              <th>Selesai</th>
              <th>Oleh</th>
              <th>Durasi</th>
              <th>Batas</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {r.stages.map((x, i) => (
              <tr
                key={i}
                className={
                  [x.over ? (x.mine ? 'sla-over' : 'sla-over-other') : x.end === null ? 'sla-active' : '', x.mine ? '' : 'sla-other'].join(' ').trim() ||
                  undefined
                }
              >
                <td>
                  {x.no}. {x.label}
                </td>
                <td className="nowrap">
                  <span className={`badge ${x.mine ? 'badge-version' : 'badge-colo'}`}>{x.mine ? `${ROLE_LABEL[x.role]} (saya)` : ROLE_LABEL[x.role]}</span>
                </td>
                <td>{x.cycle}</td>
                <td className="nowrap">{fmtAt(x.start)}</td>
                <td className="nowrap">{x.end ? fmtAt(x.end) : x.queued ? 'antre' : x.paused ? 'jeda' : 'berjalan'}</td>
                <td className="nowrap muted">{x.by || '-'}</td>
                <td className="nowrap" title={x.excluded >= 1 ? `${fmtMinutes(x.excluded, s)} jeda/antre tidak dihitung` : undefined}>
                  {x.skipped ? 'dilewati' : dur(x.minutes)}
                  {x.excluded >= 1 && <span className="muted small"> (−{fmtMinutes(x.excluded, s)})</span>}
                </td>
                <td className="nowrap">{x.limit === null ? '-' : fmtMinutes(x.limit, s)}</td>
                <td>
                  {x.over ? (
                    <span className={`badge ${x.mine ? 'badge-bad' : 'badge-warn'}`}>{x.mine ? 'Lewat' : 'Lewat (tim lain)'}</span>
                  ) : x.end && x.limit !== null && !x.skipped ? (
                    <span className="badge badge-ok">OK</span>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        Durasi dalam waktu kerja ({s.workStart}–{s.workEnd}
        {s.breakStart ? `, istirahat ${s.breakStart}–${s.breakEnd}` : ''}); waktu di status jeda tidak dihitung
        {s.queueOne ? ', begitu pula waktu antre saat task lain masih In Progress' : ''}. "Oleh" = pengguna yang memindahkan status penutup tahapan. Peran saya
        diatur di Pengaturan → Task → Aturan SLA.
      </p>
    </section>
  )
}
