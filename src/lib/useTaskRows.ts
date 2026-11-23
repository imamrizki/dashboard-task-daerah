import { useEffect, useMemo, useState } from 'react'
import { localDate } from '../../shared/redmine'
import { useRm } from '../rmStore'
import { useStore } from '../store'
import { buildRows, type TaskRow } from './tasks'

// Tanggal lokal hari ini; diperbarui bila lewat tengah malam saat aplikasi dibiarkan terbuka.
export function useToday(): string {
  const [today, setToday] = useState(() => localDate(new Date()))
  useEffect(() => {
    const t = setInterval(() => setToday((d) => {
      const n = localDate(new Date())
      return n === d ? d : n
    }), 60_000)
    return () => clearInterval(t)
  }, [])
  return today
}

export function useTaskRows(): TaskRow[] {
  const snapshot = useRm((s) => s.snapshot)
  const settings = useRm((s) => s.settings)
  const dataset = useStore((s) => s.dataset)
  const today = useToday()
  return useMemo(() => (snapshot && settings ? buildRows(snapshot.issues, dataset?.items ?? [], settings, today) : []), [snapshot, settings, dataset, today])
}
