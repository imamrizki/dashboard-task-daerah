// Label tautan task Redmine berdasarkan tracker-nya, mis. BUGFIX#146190 atau ENHANCE#146195.
// Tracker diambil dari data task yang sudah ada (snapshot); sisanya diminta ke Redmine sekaligus (satu permintaan per batch)
// dan disimpan di cache selama aplikasi berjalan.
import { useEffect } from 'react'
import { create } from 'zustand'
import { useRm } from '../rmStore'

const SHORT: Record<string, string> = { ENHANCEMENT: 'ENHANCE', DEVELOPMENT: 'DEV' }

// "Bug Fix" → BUGFIX, "Enhancement" → ENHANCE, "Support" → SUPPORT.
export const trackerCode = (tracker: string): string => {
  const k = tracker.toUpperCase().replace(/[^A-Z0-9]/g, '')
  return SHORT[k] ?? k
}

export const issueLabel = (id: number, tracker: string | null | undefined): string => (tracker ? `${trackerCode(tracker)}#${id}` : `#${id}`)

// null = sudah ditanyakan tetapi tidak ditemukan / tidak bisa dilihat.
const useTrackers = create<{ map: Record<number, string | null> }>(() => ({ map: {} }))

const pending = new Set<number>()
let timer: ReturnType<typeof setTimeout> | undefined

function flush(): void {
  timer = undefined
  const ids = [...pending]
  pending.clear()
  for (let k = 0; k < ids.length; k += 100) {
    const chunk = ids.slice(k, k + 100)
    void window.api.redmine.trackers(chunk).then((r) => {
      const found = r.ok ? r.data : {}
      const next: Record<number, string | null> = {}
      // Gagal (mis. offline): jangan dicatat, supaya dicoba lagi saat tautan dirender ulang.
      for (const id of chunk) if (r.ok) next[id] = found[id] ?? null
      useTrackers.setState((s) => ({ map: { ...s.map, ...next } }))
    })
  }
}

function request(id: number): void {
  if (pending.has(id)) return
  pending.add(id)
  timer ??= setTimeout(flush, 40)
}

export function useIssueTracker(id: number): string | null {
  const known = useRm((s) => {
    const snap = s.snapshot
    if (!snap) return null
    return snap.issues.find((i) => i.id === id)?.tracker ?? snap.past?.find((i) => i.id === id)?.tracker ?? null
  })
  const cached = useTrackers((s) => s.map[id])
  const need = !known && cached === undefined
  useEffect(() => {
    if (need) request(id)
  }, [need, id])
  return known ?? cached ?? null
}
