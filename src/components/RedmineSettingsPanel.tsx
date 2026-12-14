import { useState, type FormEvent } from 'react'
import { ROLE_LABEL } from '../../shared/sla'
import type { RedmineSettingsInput, RedmineSettingsView, RmOption, RmTeam, RmTeamMembers, SlaRole, SlaSettings } from '../../shared/types'
import { useRm } from '../rmStore'
import { useStore } from '../store'

type Notice = { kind: 'ok' | 'err'; text: string } | null
const DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab']
const ROLE_OPTIONS = Object.entries(ROLE_LABEL) as [SlaRole, string][]
const ROLE_HINT: Record<SlaRole, string> = {
  assign: 'New → Assigned',
  dev: 'Assigned → In Progress, In Progress → Ready to test / Resolved (Bug Fix)',
  qa: 'Ready to test → Testing, Testing → Test-Passed/Failed',
  deploy: 'Test-Passed → Deployed (mengacu Tanggal & Jam Deploy)',
  support: 'Tahapan tracker Support, Deployed → Resolved/Closed'
}
const numOrNull = (v: string): number | null => (v.trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v))

const toList = (t: string) =>
  t
    .split(/[,\n]/)
    .map((x) => x.trim())
    .filter(Boolean)

export function RedmineSettingsPanel({ settings }: { settings: RedmineSettingsView }) {
  const { saveSettings, openSettings } = useRm()
  const showToast = useStore((s) => s.showToast)
  const [form, setForm] = useState<RedmineSettingsView>(settings)
  const [waiting, setWaiting] = useState(settings.waitingStatuses.join(', '))
  const [done, setDone] = useState(settings.doneStatuses.join(', '))
  const [holidays, setHolidays] = useState(settings.sla.holidays.join(', '))
  const [pauses, setPauses] = useState(settings.sla.pauseStatuses.join(', '))
  const [apiKey, setApiKey] = useState('')
  const [clearKey, setClearKey] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  const [saveErr, setSaveErr] = useState<string | null>(null)
  // Pilihan tim untuk Pantau tim; dimuat saat diminta (bisa butuh beberapa permintaan ke Redmine).
  const [teams, setTeams] = useState<RmTeam[] | null>(null)
  // Grup yang saya ikuti, dari sinkron terakhir (dipakai sebelum daftar tim dimuat).
  const myGroupIds = useRm((s) => s.snapshot?.groupIds)
  const [teamsBusy, setTeamsBusy] = useState(false)
  const [teamsErr, setTeamsErr] = useState<string | null>(null)
  const [teamQuery, setTeamQuery] = useState('')
  // Anggota per tim terpilih (dimuat per tim saat diminta).
  const [members, setMembers] = useState<Record<number, RmTeamMembers>>({})
  const [membersBusy, setMembersBusy] = useState<number | null>(null)
  const [membersErr, setMembersErr] = useState<Record<number, string>>({})

  const set = <K extends keyof RedmineSettingsView>(key: K, value: RedmineSettingsView[K]) => setForm((f) => ({ ...f, [key]: value }))
  const setSla = <K extends keyof SlaSettings>(key: K, value: SlaSettings[K]) => setForm((f) => ({ ...f, sla: { ...f.sla, [key]: value } }))
  const sla = form.sla

  const toInput = (): RedmineSettingsInput => {
    const { hasKey: _ignored, ...rest } = form
    void _ignored
    return {
      ...rest,
      waitingStatuses: toList(waiting),
      doneStatuses: toList(done),
      sla: { ...form.sla, holidays: toList(holidays), pauseStatuses: toList(pauses) },
      apiKey: clearKey ? null : apiKey.trim() !== '' ? apiKey.trim() : undefined
    }
  }

  const test = async () => {
    setBusy(true)
    setNotice(null)
    const r = await window.api.redmine.settings.test(toInput())
    setBusy(false)
    setNotice(r.ok ? { kind: 'ok', text: `Terhubung sebagai ${r.data.user} (${r.data.login}).` } : { kind: 'err', text: r.message })
  }

  const loadTeams = async () => {
    setTeamsBusy(true)
    setTeamsErr(null)
    const r = await window.api.redmine.teams()
    setTeamsBusy(false)
    if (r.ok) setTeams(r.data)
    else setTeamsErr(r.code === 'NOT_CONFIGURED' ? 'Simpan URL dan API key Redmine dulu.' : r.message)
  }
  const isWatched = (id: number) => form.watchTeams.some((t) => t.id === id)
  // Melepas tim ikut melepas orang yang dipilih dari tim itu.
  const toggleTeam = (t: RmOption) =>
    setForm((f) =>
      f.watchTeams.some((x) => x.id === t.id)
        ? { ...f, watchTeams: f.watchTeams.filter((x) => x.id !== t.id), watchUsers: f.watchUsers.filter((u) => u.team !== t.id) }
        : { ...f, watchTeams: [...f.watchTeams, { id: t.id, name: t.name }] }
    )
  const loadMembers = async (teamId: number) => {
    setMembersBusy(teamId)
    setMembersErr((e) => ({ ...e, [teamId]: '' }))
    const r = await window.api.redmine.teamMembers(teamId)
    setMembersBusy(null)
    if (r.ok) setMembers((m) => ({ ...m, [teamId]: r.data }))
    else setMembersErr((e) => ({ ...e, [teamId]: r.code === 'NOT_CONFIGURED' ? 'Simpan URL dan API key Redmine dulu.' : r.message }))
  }
  const isUserWatched = (id: number) => form.watchUsers.some((u) => u.id === id)
  const toggleUser = (teamId: number, u: RmOption) =>
    set('watchUsers', isUserWatched(u.id) ? form.watchUsers.filter((x) => x.id !== u.id) : [...form.watchUsers, { id: u.id, name: u.name, team: teamId }])
  // Pilihan orang satu tim: hasil muat + orang yang sudah dipilih dari tim itu.
  const memberOptions = (teamId: number): RmOption[] => {
    const m = new Map<number, string>()
    for (const u of [...(members[teamId]?.members ?? []), ...form.watchUsers.filter((x) => x.team === teamId)]) if (!m.has(u.id)) m.set(u.id, u.name)
    return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
  }
  const peopleOff = !form.watchEnabled || form.watchMembers
  // Daftar pilihan: hasil muat + tim terpilih (agar tetap terlihat walau belum dimuat), disaring kata kunci; grup saya di depan.
  const teamOptions = (() => {
    const mine = new Set([...(myGroupIds ?? []), ...(teams ?? []).filter((t) => t.mine).map((t) => t.id)])
    const m = new Map<number, RmTeam>()
    for (const t of [...(teams ?? []), ...form.watchTeams]) if (!m.has(t.id)) m.set(t.id, { id: t.id, name: t.name, mine: mine.has(t.id) })
    const q = teamQuery.trim().toLowerCase()
    return [...m.values()]
      .filter((t) => !q || t.name.toLowerCase().includes(q))
      .sort((a, b) => Number(b.mine) - Number(a.mine) || a.name.localeCompare(b.name))
  })()

  const testNotify = async () => {
    const r = await window.api.redmine.testNotify()
    showToast(r.ok ? 'Notifikasi percobaan dikirim. Bila tidak muncul, periksa pengaturan notifikasi Windows (Fokus/Jangan ganggu).' : r.message)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setSaveErr(null)
    const err = await saveSettings(toInput())
    setBusy(false)
    if (err) return setSaveErr(err.message)
    openSettings(false)
  }

  const keyPlaceholder = settings.hasKey && !clearKey ? '•••••••• (tersimpan, kosongkan untuk tetap)' : ''
  const check = (key: keyof RedmineSettingsView, text: string, disabled = false) => (
    <label className="check">
      <input type="checkbox" checked={form[key] as boolean} disabled={disabled} onChange={(e) => set(key, e.target.checked as never)} />
      <span>{text}</span>
    </label>
  )
  const slaOff = !sla.enabled

  return (
    <div className="settings-pane">
      <form className="settings-form rm-settings" onSubmit={submit}>
        <h3>Task (Redmine)</h3>

        {/* Koneksi: alamat, API key, dan uji koneksi berdekatan supaya hasil uji langsung terlihat. */}
        <section className="set-card">
          <h4>Koneksi Redmine</h4>
          <label>
            URL Redmine
            <input value={form.baseUrl} onChange={(e) => set('baseUrl', e.target.value)} spellCheck={false} />
          </label>
          <label>
            API key pribadi
            <input
              type="password"
              value={apiKey}
              placeholder={keyPlaceholder}
              disabled={clearKey}
              onChange={(e) => setApiKey(e.target.value)}
              autoComplete="new-password"
              spellCheck={false}
            />
          </label>
          {settings.hasKey && (
            <label className="check">
              <input type="checkbox" checked={clearKey} onChange={(e) => setClearKey(e.target.checked)} />
              <span>Hapus API key tersimpan</span>
            </label>
          )}
          <p className="hint">
            Redmine → My account → <b>API access key</b> → Show (bukan Atom access key). Key disimpan terenkripsi (DPAPI Windows) dan hanya dipakai oleh
            proses utama. Key berhak seperti akun Anda, jadi gunakan Reset di Redmine bila pernah terlihat orang lain.
          </p>
          <div className="set-card-foot">
            <button type="button" onClick={test} disabled={busy}>
              Uji koneksi
            </button>
            {notice && <div className={`notice ${notice.kind}`}>{notice.text}</div>}
          </div>
        </section>

        <section className="set-card">
          <h4>Pemeriksaan & pengingat</h4>
          <div className="row">
            <label>
              Cek task tiap (menit)
              <input type="number" min={1} max={60} value={form.pollMinutes} onChange={(e) => set('pollMinutes', Number(e.target.value))} />
            </label>
            <label>
              Pengingat deploy (menit sebelum jam)
              <input type="number" min={0} max={240} value={form.deployLeadMin} onChange={(e) => set('deployLeadMin', Number(e.target.value))} />
            </label>
          </div>
        </section>

        <section className="set-card">
          <div className="set-card-head">
            <h4>Pantau tim</h4>
            <label className="check">
              <input type="checkbox" checked={form.watchEnabled} onChange={(e) => set('watchEnabled', e.target.checked)} />
              <span>Aktif</span>
            </label>
          </div>
          <p className="hint">
            Task terbuka tim terpilih tampil di tab <b>Pantau tim</b> di menu Tugas. Ini satu-satunya sumber task tim: task yang ditugaskan ke grup
            Anda pun hanya tampil bila grupnya dipilih di sini. Task pantauan tidak dihitung di poin Anda; notifikasi hanya untuk task baru yang masuk
            ke tim (opsi di Notifikasi desktop).
          </p>
          <div className={`set-group ${form.watchEnabled ? '' : 'is-off'}`}>
            <div className="team-pick-bar">
              <input
                type="search"
                placeholder="Cari tim, mis. Team PDL Retribusi"
                value={teamQuery}
                onChange={(e) => setTeamQuery(e.target.value)}
                disabled={!form.watchEnabled}
                aria-label="Cari tim"
              />
              <button type="button" onClick={() => void loadTeams()} disabled={teamsBusy || !form.watchEnabled}>
                {teamsBusy ? 'Memuat…' : teams ? 'Muat ulang daftar tim' : 'Muat daftar tim'}
              </button>
            </div>
            {teamsErr && <div className="notice err">{teamsErr}</div>}
            {teamOptions.length > 0 ? (
              <div className="set-chips team-chips">
                {teamOptions.map((t) => (
                  <label
                    key={t.id}
                    className={`check chip-check ${t.mine ? 'is-mine' : ''}`}
                    title={t.mine ? 'Grup Anda: task yang ditugaskan ke grup ini hanya tampil bila grup ini dipilih' : undefined}
                  >
                    <input type="checkbox" checked={isWatched(t.id)} disabled={!form.watchEnabled} onChange={() => toggleTeam(t)} />
                    <span>{t.name}</span>
                    {t.mine && <em className="team-mine">grup saya</em>}
                  </label>
                ))}
              </div>
            ) : (
              <p className="hint">
                {teams ? 'Tidak ada tim yang cocok.' : 'Tekan "Muat daftar tim" untuk memilih tim (grup Redmine), misalnya Team PBB BPHTB atau Team Add Ons.'}
              </p>
            )}
            <p className="hint">
              {form.watchTeams.length === 0 ? 'Belum ada tim dipilih.' : `${form.watchTeams.length} tim dipilih: ${form.watchTeams.map((t) => t.name).join(', ')}.`}
              {!form.watchMembers && form.watchUsers.length > 0 && ` ${form.watchUsers.length} anggota dipantau: ${form.watchUsers.map((u) => u.name).join(', ')}.`}
            </p>
            {check('watchMembers', 'Sertakan task yang sudah diambil semua anggota tim (bukan hanya yang masih di antrean tim) · bisa banyak', !form.watchEnabled)}
            {form.watchTeams.length > 0 && (
              <div className={`team-people ${peopleOff ? 'is-off' : ''}`}>
                <p className="hint">
                  {form.watchMembers
                    ? 'Semua anggota tim sudah disertakan. Matikan opsi di atas untuk memilih anggota tertentu saja.'
                    : 'Atau pilih anggota tertentu: task terbuka yang ditugaskan ke orang tersebut ikut tampil di Pantau tim.'}
                </p>
                {form.watchTeams.map((t) => {
                  const opts = memberOptions(t.id)
                  const info = members[t.id]
                  return (
                    <div key={t.id} className="team-people-group">
                      <div className="team-people-head">
                        <b>Anggota {t.name}</b>
                        <button type="button" className="small" onClick={() => void loadMembers(t.id)} disabled={peopleOff || membersBusy !== null}>
                          {membersBusy === t.id ? 'Memuat…' : info ? 'Muat ulang' : 'Muat anggota'}
                        </button>
                      </div>
                      {membersErr[t.id] && <div className="notice err">{membersErr[t.id]}</div>}
                      {opts.length > 0 ? (
                        <div className="set-chips team-chips">
                          {opts.map((u) => (
                            <label key={u.id} className="check chip-check">
                              <input type="checkbox" checked={isUserWatched(u.id)} disabled={peopleOff} onChange={() => toggleUser(t.id, u)} />
                              <span>{u.name}</span>
                            </label>
                          ))}
                        </div>
                      ) : (
                        <p className="hint">{info ? 'Tidak ada anggota yang ditemukan.' : 'Tekan "Muat anggota" untuk menampilkan orang di tim ini.'}</p>
                      )}
                      {info && !info.complete && (
                        <p className="hint">Daftar diambil dari task terbuka tim (daftar anggota lengkap hanya untuk admin Redmine); anggota tanpa task terbuka tidak terlihat.</p>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </section>

        <section className="set-card">
          <div className="set-card-head">
            <h4>Notifikasi desktop</h4>
            <label className="check">
              <input type="checkbox" checked={form.notifyEnabled} onChange={(e) => set('notifyEnabled', e.target.checked)} />
              <span>Aktif</span>
            </label>
          </div>
          <div className="set-checks">
            {check('notifyAssigned', 'Task baru ditugaskan ke saya', !form.notifyEnabled)}
            {check('notifyComment', 'Komentar baru dari orang lain', !form.notifyEnabled)}
            {check('notifyDue', 'Jatuh tempo hari ini dan lewat jatuh tempo', !form.notifyEnabled)}
            {check('notifyDeploy', 'Jadwal deploy hari ini (Tanggal & Jam Deploy)', !form.notifyEnabled)}
            {check('notifyStatus', 'Perubahan status oleh orang lain (Test-Passed siap deploy, dikembalikan dari testing)', !form.notifyEnabled)}
            {check('notifyTeamQueue', 'Task baru masuk ke tim yang dipantau · bisa ramai', !form.notifyEnabled)}
          </div>
          <div className="set-card-foot">
            <button type="button" onClick={() => void testNotify()}>
              Tes notifikasi
            </button>
          </div>
        </section>

        <section className="set-card">
          <h4>Latar belakang</h4>
          {check('runInTray', 'Tombol tutup menyembunyikan ke tray (perlu agar notifikasi tetap muncul)')}
          {check('autoStart', 'Jalankan otomatis saat Windows dimulai (hanya versi terpasang/portable)')}
        </section>

        <details className="set-card">
          <summary>
            <h4>Aturan SLA</h4>
            <span className="muted small">Pedoman SLA Tim Produksi V-TAX · {sla.enabled ? 'dipantau' : 'tidak dipantau'}</span>
          </summary>

          <div className="set-group">
            <label className="check">
              <input type="checkbox" checked={sla.enabled} onChange={(e) => setSla('enabled', e.target.checked)} />
              <span>Pantau SLA (kolom SLA, KPI Lewat SLA, dan linimasa di detail task)</span>
            </label>
            <label className="check">
              <input type="checkbox" checked={sla.notify} disabled={slaOff} onChange={(e) => setSla('notify', e.target.checked)} />
              <span>Notifikasi saat tahapan task giliran saya hampir habis atau lewat batas</span>
            </label>
            <label className="check">
              <input type="checkbox" checked={sla.queueOne} disabled={slaOff} onChange={(e) => setSla('queueOne', e.target.checked)} />
              <span>
                Kerjakan satu per satu (pemantauan pribadi, di luar pedoman)
                <small className="hint">
                  Task menunggu tidak dihitung selama ada task lain saya yang In Progress dengan prioritas sama atau lebih tinggi (sebatas estimasinya),
                  atau ada task menunggu yang lebih didahulukan (Immediate &gt; Urgent &gt; High &gt; Normal &gt; Low, lalu yang paling lama di-assign).
                  Berlaku untuk Assigned → In Progress dan Test-Failed → In Progress.
                </small>
              </span>
            </label>
          </div>

          <div className="set-group">
            <h5>Peran saya</h5>
            <p className="hint">Hanya pelanggaran pada tahapan peran ini yang dihitung di kartu, tag, dan notifikasi.</p>
            <div className="set-chips">
              {ROLE_OPTIONS.map(([role, label]) => (
                <label key={role} className="check chip-check" title={ROLE_HINT[role]}>
                  <input
                    type="checkbox"
                    checked={sla.myRoles.includes(role)}
                    onChange={(e) => setSla('myRoles', e.target.checked ? [...sla.myRoles, role] : sla.myRoles.filter((x) => x !== role))}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <p className="hint">
              Developer: Assigned → In Progress → Ready to test (dan Bug Fix sampai Resolved). Tester/QA: Ready to test → Testing → Test-Passed/Failed.
              Deployment: Test-Passed → Deployed. Support: tahapan tracker Support dan Deployed → Closed. Penugasan: New → Assigned. Tahapan tim lain tetap
              tampil di detail task.
            </p>
          </div>

          <div className="set-group">
            <h5>Jam kerja</h5>
            <div className="set-chips">
              {DAYS.map((d, i) => (
                <label key={d} className="check chip-check">
                  <input
                    type="checkbox"
                    checked={sla.workDays.includes(i)}
                    onChange={(e) => setSla('workDays', e.target.checked ? [...sla.workDays, i].sort() : sla.workDays.filter((x) => x !== i))}
                  />
                  <span>{d}</span>
                </label>
              ))}
            </div>
            <p className="hint">Centang Sabtu/Minggu untuk tim shift.</p>
            <div className="row r4">
              <label>
                Mulai kerja
                <input type="time" value={sla.workStart} onChange={(e) => setSla('workStart', e.target.value)} />
              </label>
              <label>
                Selesai kerja
                <input type="time" value={sla.workEnd} onChange={(e) => setSla('workEnd', e.target.value)} />
              </label>
              <label>
                Istirahat mulai
                <input type="time" value={sla.breakStart} onChange={(e) => setSla('breakStart', e.target.value)} />
              </label>
              <label>
                Istirahat selesai
                <input type="time" value={sla.breakEnd} onChange={(e) => setSla('breakEnd', e.target.value)} />
              </label>
            </div>
            <div className="row">
              <label>
                Hari libur (YYYY-MM-DD, pisahkan dengan koma)
                <textarea rows={2} value={holidays} onChange={(e) => setHolidays(e.target.value)} placeholder="2026-12-25, 2027-01-01" />
              </label>
              <label>
                Status jeda: hitungan berhenti sementara
                <textarea rows={2} value={pauses} onChange={(e) => setPauses(e.target.value)} />
              </label>
            </div>
          </div>

          <div className="set-group">
            <h5>Ambang & poin</h5>
            <div className="row r4">
              <label>
                Peringatan pada (% batas)
                <input type="number" min={10} max={100} value={sla.warnPercent} onChange={(e) => setSla('warnPercent', Number(e.target.value))} />
              </label>
              <label>
                Kapasitas Poin / hari
                <input type="number" min={0.5} max={100} step="any" value={sla.pointsPerDay} onChange={(e) => setSla('pointsPerDay', Number(e.target.value))} />
              </label>
              <label>
                Poin maks. Minor
                <input type="number" min={0} step="any" value={sla.poinMinorMax ?? ''} onChange={(e) => setSla('poinMinorMax', numOrNull(e.target.value))} />
              </label>
              <label>
                Poin maks. Medium
                <input type="number" min={0} step="any" value={sla.poinMediumMax ?? ''} onChange={(e) => setSla('poinMediumMax', numOrNull(e.target.value))} />
              </label>
            </div>
            <p className="hint">
              Batas per tahapan mengikuti pedoman. Batas In Progress → Ready to test (Enhancement) = Estimasi waktu developer, dan In Progress → Resolved
              (Support) = Estimasi Waktu Pengerjaan. Bila Estimasi waktu kosong, kategori diambil dari Poin (Minor 8 jam, Medium 24 jam, Major 40 jam); bila
              Estimasi pengerjaan Support kosong, dipakai 15 menit (Tarikan Data 1 jam).
            </p>
          </div>
        </details>

        <details className="set-card">
          <summary>
            <h4>Kelompok status</h4>
            <span className="muted small">Menentukan task masuk “giliran saya”, “menunggu”, atau “selesai”</span>
          </summary>
          <div className="row">
            <label>
              Menunggu pihak lain (pisahkan dengan koma)
              <textarea rows={3} value={waiting} onChange={(e) => setWaiting(e.target.value)} />
            </label>
            <label>
              Selesai di sisi saya
              <textarea rows={3} value={done} onChange={(e) => setDone(e.target.value)} />
            </label>
          </div>
          <p className="hint">Status lain dianggap “giliran saya”. Task yang ditugaskan ke tim tampil di “Pantau tim” bila timnya dipilih.</p>
        </details>

        <div className="actions">
          {saveErr && <div className="notice err">{saveErr}</div>}
          <span className="spacer" />
          <button type="button" onClick={() => openSettings(false)} disabled={busy}>
            Batal
          </button>
          <button type="submit" className="primary" disabled={busy}>
            Simpan
          </button>
        </div>
      </form>
    </div>
  )
}
