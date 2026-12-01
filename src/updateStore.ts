import { create } from 'zustand'
import type { UpdateState } from '../shared/types'
import { useStore } from './store'

interface UpdateStore {
  state: UpdateState | null
  // Banner disembunyikan untuk versi tertentu (sampai versi lain muncul).
  dismissed: string | null
  init: () => void
  check: () => Promise<void>
  install: () => Promise<void>
  downloadPortable: () => Promise<void>
  dismiss: () => void
}

let started = false

export const useUpdate = create<UpdateStore>((set, get) => ({
  state: null,
  dismissed: null,

  init() {
    if (started) return
    started = true
    void window.api.update.state().then((r) => r.ok && set({ state: r.data }))
    window.api.update.onState((state) => set({ state }))
  },

  async check() {
    const toast = useStore.getState().showToast
    const r = await window.api.update.check()
    if (!r.ok) return toast(r.message)
    set({ state: r.data, dismissed: null })
    const s = r.data
    if (s.status === 'none') toast(`Aplikasi sudah versi terbaru (${s.current}).`)
    else if (s.status === 'error') toast(s.error ?? 'Gagal memeriksa pembaruan.')
    else if (s.status === 'downloading') toast(`Versi ${s.latest} sedang diunduh…`)
  },

  async install() {
    const r = await window.api.update.install()
    if (!r.ok) useStore.getState().showToast(r.message)
  },

  async downloadPortable() {
    const r = await window.api.update.downloadPortable()
    if (!r.ok) useStore.getState().showToast(r.message)
  },

  dismiss() {
    set({ dismissed: get().state?.latest ?? null })
  }
}))
