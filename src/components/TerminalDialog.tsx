import { Terminal } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useStore } from '../store'

export function TerminalDialog() {
  const dlg = useStore((s) => s.termDlg)
  const { openTerminal, closeTermDlg } = useStore.getState()
  const [f, setF] = useState({ username: '', password: '', privateKeyPath: '', passphrase: '', save: true })
  const [busy, setBusy] = useState(false)
  if (!dlg) return null

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    await openTerminal(dlg.item, false, {
      username: f.username || undefined,
      password: f.password || undefined,
      privateKeyPath: f.privateKeyPath || undefined,
      passphrase: f.passphrase || undefined,
      save: f.save
    })
    setBusy(false)
    setF((s) => ({ ...s, password: '', passphrase: '' }))
  }

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Kredensial terminal">
      <form className="modal" onSubmit={submit}>
        <h2 className="with-icon">
          <Terminal /> Terminal SSH: {dlg.item.kota_kabupaten}
        </h2>
        <p className="hint">
          Kredensial untuk {dlg.item.hostId}. Kolom kosong memakai nilai di vault. Tanpa password, ssh akan memintanya sendiri di jendela terminal.
        </p>
        {dlg.error && <div className="notice err">{dlg.error}</div>}
        <div className="grid4 two">
          <input placeholder="Username" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} autoFocus autoComplete="off" aria-label="Username" />
          <input type="password" placeholder="Password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" aria-label="Password" />
          <input placeholder="Path private key (OpenSSH)" value={f.privateKeyPath} onChange={(e) => setF({ ...f, privateKeyPath: e.target.value })} aria-label="Path private key" />
          <input type="password" placeholder="Passphrase key" value={f.passphrase} onChange={(e) => setF({ ...f, passphrase: e.target.value })} autoComplete="new-password" aria-label="Passphrase" />
        </div>
        <label className="check">
          <input type="checkbox" checked={f.save} onChange={(e) => setF({ ...f, save: e.target.checked })} />
          Simpan ke vault
        </label>
        <div className="actions">
          <span className="spacer" />
          <button type="button" onClick={closeTermDlg} disabled={busy}>
            Batal
          </button>
          <button type="submit" className="primary" disabled={busy}>
            Buka terminal
          </button>
        </div>
      </form>
    </div>
  )
}
