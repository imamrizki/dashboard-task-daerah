// Isi jendela file manager tersendiri (dibuka lewat window.api.fm.open; target dibawa di hash URL #fm=...).
import { useEffect } from 'react'
import type { FmTarget } from '../../shared/types'
import { applyTheme } from '../store'
import { FileManager } from './FileManager'
import { PromptDialog } from './PromptDialog'
import { Toast } from './Toast'

// Target dari hash; null bila jendela ini bukan jendela file manager atau hash rusak.
export function fmTargetFromHash(hash: string): FmTarget | null {
  const m = /^#fm=(.+)$/.exec(hash)
  if (!m) return null
  try {
    const t = JSON.parse(decodeURIComponent(m[1])) as FmTarget
    return t && typeof t.hostId === 'string' && typeof t.host === 'string' && typeof t.port === 'number' && typeof t.label === 'string'
      ? { ...t, forceCreds: t.forceCreds === true }
      : null
  } catch {
    return null
  }
}

export function FmWindow({ target }: { target: FmTarget }) {
  useEffect(() => {
    document.title = `${target.label} · File manager`
  }, [target.label])

  // Tema ikut berubah bila diganti di jendela utama (localStorage dipakai bersama).
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'theme' && (e.newValue === 'light' || e.newValue === 'dark')) applyTheme(e.newValue)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  return (
    <>
      <FileManager target={target} />
      <PromptDialog />
      <Toast />
    </>
  )
}
