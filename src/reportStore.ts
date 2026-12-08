// State halaman Laporan SLA disimpan di luar komponen: hasil, isian, dan progres tetap ada saat berpindah menu,
// dan penyusunan yang sedang berjalan tidak terputus.
import { create } from 'zustand'
import { localDate } from '../shared/redmine'
import type { PointReport, PointRequest } from '../shared/pointReport'
import { DEFAULT_REPORT_PROJECT, type ReportProgress, type ReportRequest, type SlaReport } from '../shared/slaReport'
import { useStore } from './store'

const PREF = 'slaReport.project'

function readProject(): string {
  try {
    return localStorage.getItem(PREF) || DEFAULT_REPORT_PROJECT
  } catch {
    return DEFAULT_REPORT_PROJECT
  }
}

interface ReportStore {
  req: ReportRequest
  busy: boolean
  progress: ReportProgress | null
  error: string | null
  report: SlaReport | null
  exporting: boolean
  setReq: (patch: Partial<ReportRequest>) => void
  run: () => Promise<void>
  cancel: () => void
  exportXlsx: () => Promise<void>
}

let subscribed = false

export const useReport = create<ReportStore>((set, get) => {
  const today = localDate(new Date())
  return {
    req: { project: readProject(), from: `${today.slice(0, 8)}01`, to: today, scope: 'all' },
    busy: false,
    progress: null,
    error: null,
    report: null,
    exporting: false,

    setReq(patch) {
      set({ req: { ...get().req, ...patch } })
    },

    async run() {
      if (get().busy) return
      if (!subscribed) {
        subscribed = true
        window.api.redmine.report.onProgress((progress) => set({ progress }))
      }
      const req = { ...get().req, project: get().req.project.trim() }
      try {
        localStorage.setItem(PREF, req.project)
      } catch {
        /* abaikan */
      }
      set({ busy: true, error: null, progress: null })
      const r = await window.api.redmine.report.generate(req)
      set({ busy: false })
      if (r.ok) set({ report: r.data })
      else if (r.code !== 'CANCELLED') set({ error: r.message })
    },

    cancel() {
      void window.api.redmine.report.cancel()
    },

    async exportXlsx() {
      set({ exporting: true })
      const r = await window.api.redmine.report.exportXlsx()
      set({ exporting: false })
      if (!r.ok) set({ error: r.message })
      else if (r.data.saved) useStore.getState().showToast('Laporan Excel tersimpan')
    }
  }
})

// ---------- Laporan Poin (terpisah dari Laporan SLA) ----------

export type ReportTab = 'sla' | 'points'
const TAB_PREF = 'report.tab'

function readTab(): ReportTab {
  try {
    return localStorage.getItem(TAB_PREF) === 'points' ? 'points' : 'sla'
  } catch {
    return 'sla'
  }
}

interface PointStore {
  tab: ReportTab
  req: PointRequest
  busy: boolean
  error: string | null
  report: PointReport | null
  exporting: boolean
  setTab: (t: ReportTab) => void
  setReq: (patch: Partial<PointRequest>) => void
  run: () => Promise<void>
  exportXlsx: () => Promise<void>
}

export const usePointReport = create<PointStore>((set, get) => {
  const today = localDate(new Date())
  return {
    tab: readTab(),
    req: { project: readProject(), from: `${today.slice(0, 8)}01`, to: today, scope: 'all', basis: 'start' },
    busy: false,
    error: null,
    report: null,
    exporting: false,

    setTab(tab) {
      set({ tab })
      try {
        localStorage.setItem(TAB_PREF, tab)
      } catch {
        /* abaikan */
      }
    },

    setReq(patch) {
      set({ req: { ...get().req, ...patch } })
    },

    async run() {
      if (get().busy) return
      const req = { ...get().req, project: get().req.project.trim() }
      try {
        localStorage.setItem(PREF, req.project)
      } catch {
        /* abaikan */
      }
      set({ busy: true, error: null })
      const r = await window.api.redmine.points.generate(req)
      set({ busy: false })
      if (r.ok) set({ report: r.data })
      else set({ error: r.message })
    },

    async exportXlsx() {
      set({ exporting: true })
      const r = await window.api.redmine.points.exportXlsx()
      set({ exporting: false })
      if (!r.ok) set({ error: r.message })
      else if (r.data.saved) useStore.getState().showToast('Laporan Poin tersimpan')
    }
  }
})
