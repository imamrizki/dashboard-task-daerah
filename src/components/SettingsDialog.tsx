import { useState, type FormEvent } from 'react'
import type { AuthMode, SettingsInput, SettingsView } from '../../shared/types'
import { useStore } from '../store'

type Notice = { kind: 'ok' | 'err'; text: string } | null

export function SettingsDialog({ settings }: { settings: SettingsView }) {
  const { saveSettings, openSettings, sync } = useStore()
  const [form, setForm] = useState<SettingsView>(settings)
  const [password, setPassword] = useState('')
  const [clearPassword, setClearPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)

  const set = <K extends keyof SettingsView>(key: K, value: SettingsView[K]) => setForm((f) => ({ ...f, [key]: value }))

  const toInput = (): SettingsInput => {
    const { hasPassword: _ignored, ...rest } = form
    void _ignored
    return { ...rest, password: clearPassword ? null : password !== '' ? password : undefined }
  }

  const test = async () => {
    setBusy(true)
    setNotice(null)
    const r = await window.api.settings.test(toInput())
    setBusy(false)
    setNotice(r.ok ? { kind: 'ok', text: `Koneksi berhasil. Server melaporkan ${r.data.total} entri.` } : { kind: 'err', text: r.message })
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setNotice(null)
    const err = await saveSettings(toInput())
    setBusy(false)
    if (err) return setNotice({ kind: 'err', text: err.message })
    openSettings(false)
    void sync()
  }

  const passwordPlaceholder = settings.hasPassword && !clearPassword ? '•••••••• (tersimpan, kosongkan untuk tetap)' : ''

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Pengaturan">
      <form className="modal" onSubmit={submit}>
        <h2>Pengaturan sumber data</h2>

        <label>
          URL endpoint
          <input value={form.endpoint} onChange={(e) => set('endpoint', e.target.value)} spellCheck={false} />
        </label>

        <div className="row">
          <label>
            Username / email
            <input value={form.username} onChange={(e) => set('username', e.target.value)} autoComplete="off" spellCheck={false} />
          </label>
          <label>
            Password
            <input
              type="password"
              value={password}
              placeholder={passwordPlaceholder}
              disabled={clearPassword}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
            />
          </label>
        </div>
        {settings.hasPassword && (
          <label className="check">
            <input type="checkbox" checked={clearPassword} onChange={(e) => setClearPassword(e.target.checked)} />
            Hapus password tersimpan
          </label>
        )}

        <label>
          Cara kirim credential
          <select value={form.authMode} onChange={(e) => set('authMode', e.target.value as AuthMode)}>
            <option value="basic">HTTP Basic (disarankan)</option>
            <option value="json">Body JSON {'{"user","pass"}'}</option>
            <option value="form">Body form {'user & pass'}</option>
          </select>
        </label>

        <details>
          <summary>Lanjutan</summary>
          <div className="row">
            <label>
              Parameter halaman
              <input value={form.pageParam} onChange={(e) => set('pageParam', e.target.value)} />
            </label>
            <label>
              Parameter limit
              <input value={form.limitParam} onChange={(e) => set('limitParam', e.target.value)} />
            </label>
          </div>
          <div className="row">
            <label>
              Ukuran halaman
              <input type="number" min={1} max={1000} value={form.pageSize} onChange={(e) => set('pageSize', Number(e.target.value))} />
            </label>
            <label>
              Timeout (detik)
              <input type="number" min={1} max={120} value={form.timeoutSec} onChange={(e) => set('timeoutSec', Number(e.target.value))} />
            </label>
          </div>
          <label className="check">
            <input type="checkbox" checked={form.autoSync} onChange={(e) => set('autoSync', e.target.checked)} />
            Sinkron otomatis saat aplikasi dibuka
          </label>
        </details>

        <p className="hint">
          Password disimpan terenkripsi (DPAPI Windows) dan hanya dipakai oleh proses utama aplikasi. Credential salah ditunda server 0,5
          detik, jadi aplikasi tidak mengulang otomatis setelah gagal.
        </p>

        {notice && <div className={`notice ${notice.kind}`}>{notice.text}</div>}

        <div className="actions">
          <button type="button" onClick={test} disabled={busy}>
            Uji koneksi
          </button>
          <span className="spacer" />
          <button type="button" onClick={() => openSettings(false)} disabled={busy}>
            Batal
          </button>
          <button type="submit" className="primary" disabled={busy}>
            Simpan &amp; sinkron
          </button>
        </div>
      </form>
    </div>
  )
}
