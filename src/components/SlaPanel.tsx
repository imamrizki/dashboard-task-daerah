import { evaluateSla, fmtMinutes, queueByIssue, ROLE_LABEL, slaBadge, slaKind, workMinutes } from '../../shared/sla'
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
  const r = evaluateSla(detail.issue, detail.log, s, now, snapshot?.groupIds, queue?.intervals)
  if (!r) return null
  // Ringkasan penyebab antre: per task penyebab, dalam menit kerja.
  const causes = new Map<string, { text: string; min: number }>()
  for (const q of queue?.spans ?? []) {
    const k = `${q.cause}:${q.other}`
    const text = q.cause === 'busy' ? `#${q.other} (${q.otherPriority}) sedang In Progress` : `menunggu giliran setelah #${q.other} (${q.otherPriority})`
    const c = causes.get(k) ?? { text, min: 0 }
    c.min += workMinutes(q.from, q.to, s)
    causes.set(k, c)
  }
  const queueText = [...causes.values()]
    .filter((c) => c.min >= 1)
    .map((c) => `${fmtMinutes(c.min, s)}: ${c.text}`)
    .join(' · ')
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
        Dasar kategori: {r.category.basis} · Total pengerjaan {dur(r.workMinutes)}
      </p>
      {queueText && (
        <p className="muted small">
          Antre (kerjakan satu per satu, prioritas {detail.issue.priority.name}): {queueText}
        </p>
      )}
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
                <td className="nowrap">
                  {x.end ? fmtAt(x.end) : x.scheduled && Date.parse(x.scheduled) > now ? 'terjadwal' : x.queued ? 'antre' : x.paused ? 'jeda' : 'berjalan'}
                </td>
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
        {s.queueOne
          ? ', begitu pula waktu antre: task Normal/Low menunggu selama ada task lain In Progress (sebatas estimasinya) atau ada task menunggu yang lebih didahulukan; Immediate, Urgent, dan High selalu dihitung'
          : ''}
        . "Oleh" = pengguna yang memindahkan status penutup tahapan. Peran saya
        diatur di Pengaturan → Task → Aturan SLA.
      </p>
    </section>
  )
}
