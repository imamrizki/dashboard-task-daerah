import { Lock, LockOpen } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useStore } from '../store'

const fmt = (ms: number) => {
  const s = Math.ceil(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function VaultButton() {
  const vault = useStore((s) => s.vault)
  const vaultAt = useStore((s) => s.vaultAt)
  const openVault = useStore((s) => s.openVault)
  const [, tick] = useState(0)
  const unlocked = !!vault?.unlocked

  // Hitung mundur auto-lock; sinkron dengan server tiap polling.
  useEffect(() => {
    if (!unlocked) return
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [unlocked])

  const left = unlocked && vault ? Math.max(0, vault.msLeft - (Date.now() - vaultAt)) : 0
  return (
    <button
      onClick={openVault}
      title={unlocked ? 'Vault terbuka. Klik untuk mengelola kredensial.' : 'Vault terkunci. Klik untuk membuka.'}
    >
      {unlocked ? <LockOpen /> : <Lock />} Vault{unlocked ? ` (${fmt(left)})` : ''}
    </button>
  )
}
