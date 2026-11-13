import { useState, type FormEvent } from 'react'
import { useStore } from '../store'

export function UnlockDialog() {
  const exists = useStore((s) => s.vault?.exists ?? true)
  const { unlockVault, closeVaultDialogs } = useStore.getState()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!exists && password !== confirm) return setError('Konfirmasi password tidak sama.')
    setBusy(true)
    const err = await unlockVault(password)
    setBusy(false)
    if (err) setError(err.message)
  }

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={exists ? 'Buka vault' : 'Buat vault'}>
      <form className="modal" onSubmit={submit}>
        <h2>{exists ? '🔐 Buka vault' : '🔐 Buat vault baru'}</h2>
        <p className="hint">
          {exists
            ? 'Masukkan master password untuk membuka kredensial SSH.'
            : 'Vault menyimpan kredensial SSH terenkripsi (scrypt + AES-256-GCM). Master password minimal 8 karakter dan tidak bisa dipulihkan jika lupa.'}
        </p>
        <label>
          Master password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus autoComplete="off" />
        </label>
        {!exists && (
          <label>
            Ulangi master password
            <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
          </label>
        )}
        {error && <div className="notice err">{error}</div>}
        <div className="actions">
          <span className="spacer" />
          <button type="button" onClick={closeVaultDialogs} disabled={busy}>
            Batal
          </button>
          <button type="submit" className="primary" disabled={busy || password === ''}>
            {exists ? 'Buka' : 'Buat vault'}
          </button>
        </div>
      </form>
    </div>
  )
}
