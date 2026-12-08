import { FileDown, RefreshCw } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import type { ServerItem } from '../shared/types'
import { isReadyEntry } from './lib/hosts'
import { CardsView } from './components/CardsView'
import { FileManager } from './components/FileManager'
import { PromptDialog } from './components/PromptDialog'
import { TerminalDialog } from './components/TerminalDialog'
import { UnlockDialog } from './components/UnlockDialog'
import { HomeView } from './components/HomeView'
import { NotesView } from './components/NotesView'
import { Sidebar } from './components/Sidebar'
import { ReportView } from './components/ReportView'
import { KpiGrid } from './components/KpiGrid'
import { SettingsModal } from './components/SettingsModal'
import { StatsView } from './components/StatsView'
import { TableView } from './components/TableView'
import { Toast } from './components/Toast'
import { TaskDetail } from './components/TaskDetail'
import { TasksView } from './components/TasksView'
import { Toolbar } from './components/Toolbar'
import { toCsv } from './lib/csv'
import { computeKpis, filterItems, groupByProduct } from './lib/data'
import { countByKey, slaOver } from './lib/tasks'
import { useTaskRows } from './lib/useTaskRows'
import { useNotes } from './notesStore'
import { useUpdate } from './updateStore'
import { UpdateBanner } from './components/UpdateBanner'
import { useRm } from './rmStore'
import { useStore } from './store'

const PAGES = {
  home: { title: 'Dashboard', sub: 'Ringkasan task, SLA, server, dan vault' },
  servers: { title: 'Server', sub: 'Katalog koneksi database & server SSH per produk' },
  tasks: { title: 'Tugas', sub: 'Tugas Redmine dan pemantauan SLA' },
  report: { title: 'Laporan', sub: 'Laporan SLA (Pedoman SLA Tim Produksi V-TAX) dan Laporan Poin, masing-masing terpisah' },
  notes: { title: 'Catatan', sub: 'Catatan pribadi, tersimpan terenkripsi di komputer ini' }
} as const

const fmtDate = (iso: string) => new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))

export function App() {
  const { ready, settings, dataset, syncing, syncError, filters, view, vault, entries, unlockOpen, fm } = useStore()
  const { init, sync, resetFilters, exportCsv, refreshVault } = useStore.getState()

  const rm = useRm()
  const taskRows = useTaskRows()

  useEffect(() => {
    void init()
    void useRm.getState().init()
    void useNotes.getState().load()
    useUpdate.getState().init()
  }, [init])

  // Hitungan task per kartu server (badge); dihitung ulang saat data task/daerah/pemetaan berubah.
  useEffect(() => {
    useRm.getState().setCounts(countByKey(taskRows))
  }, [taskRows])

  // Polling status vault (auto-lock bisa terjadi kapan saja di main process).
  useEffect(() => {
    const t = setInterval(() => void refreshVault(), 5000)
    return () => clearInterval(t)
  }, [refreshVault])

  const items = useMemo(() => dataset?.items ?? [], [dataset])
  const kpis = useMemo(() => computeKpis(items), [items])
  const isReady = useMemo(() => (vault?.unlocked ? (i: ServerItem) => !!i.hostId && isReadyEntry(entries[i.hostId]) : undefined), [vault?.unlocked, entries])
  const filtered = useMemo(() => filterItems(items, filters, isReady), [items, filters, isReady])
  const myOpen = useMemo(() => taskRows.filter((r) => r.bucket === 'mine'), [taskRows])
  const myAlert = myOpen.some((r) => r.overdue || slaOver(r))
  const groups = useMemo(() => groupByProduct(filtered), [filtered])

  // Tinggi header (bisa membungkus baris) dipakai filter task agar menempel tepat di bawahnya saat scroll.
  useEffect(() => {
    const el = document.querySelector('.top-sticky')
    if (!el) return
    const set = () => document.documentElement.style.setProperty('--topbar-h', `${el.getBoundingClientRect().height}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ready, settings, rm.mode])

  if (!ready || !settings) return <div className="center">Memuat…</div>

  const taskLayers = [
    ...Object.entries(rm.parked).flatMap(([mode, id]) => (typeof id === 'number' ? [{ mode, id }] : [])),
    ...(rm.detailId !== null ? [{ mode: rm.mode as string, id: rm.detailId }] : [])
  ]

  const page = PAGES[rm.mode]

  return (
    <div className={`shell ${rm.navCollapsed ? 'nav-collapsed' : ''}`}>
      <Sidebar taskCount={rm.state?.configured ? myOpen.length : null} taskAlert={myAlert} />
      <main className="app">
        {/* Banner pembaruan + judul halaman menempel di atas saat halaman digulir. --topbar-h = tinggi keduanya. */}
        <div className="top-sticky">
          <UpdateBanner />
          <header className="topbar">
            <div className="page-title">
              <h1>{page.title}</h1>
              <p className="muted">{page.sub}</p>
            </div>
            {rm.mode === 'servers' && (
              <div className="header-actions">
                <span className="muted small">{dataset ? `Terakhir sinkron: ${fmtDate(dataset.syncedAt)}` : 'Belum pernah sinkron'}</span>
                <button onClick={() => void sync()} disabled={syncing}>
                  <RefreshCw className={syncing ? 'spin' : ''} />
                  {syncing ? 'Menyinkronkan…' : 'Sinkron'}
                </button>
                <button onClick={() => void exportCsv(toCsv(groups))} disabled={filtered.length === 0} title="Ekspor daftar yang sedang tampil">
                  <FileDown /> Export CSV
                </button>
              </div>
            )}
          </header>
        </div>

        {rm.mode === 'servers' && syncError && !dataset && (
          <div className="notice err" role="alert">
            {syncError.message}
          </div>
        )}

        {rm.mode === 'home' ? (
          <HomeView />
        ) : rm.mode === 'tasks' ? (
          <TasksView />
        ) : rm.mode === 'report' ? (
          <ReportView />
        ) : rm.mode === 'notes' ? (
          <NotesView />
        ) : items.length === 0 ? (
          <div className="empty">
            <h3>{syncing ? 'Mengambil data…' : 'Belum ada data'}</h3>
            {!syncing && <p className="muted">Atur endpoint dan credential di Pengaturan, lalu sinkron.</p>}
          </div>
        ) : (
          <>
            <Toolbar items={items} filtered={filtered} />
            <KpiGrid kpis={kpis} />
            {filtered.length === 0 ? (
              <div className="empty">
                <h3>Tidak ada data ditemukan</h3>
                <p className="muted">Sesuaikan kata kunci pencarian atau reset filter.</p>
                <button onClick={resetFilters}>Reset filter</button>
              </div>
            ) : view === 'cards' ? (
              <CardsView groups={groups} />
            ) : view === 'table' ? (
              <TableView groups={groups} />
            ) : (
              <StatsView items={filtered} />
            )}
          </>
        )}
      </main>

      {/* Modal task per menu. Milik menu lain disembunyikan (bukan dilepas) agar kembali utuh saat menunya dibuka lagi. */}
      {taskLayers.map((t) => (
        <TaskDetail key={`${t.mode}:${t.id}`} id={t.id} hidden={t.mode !== rm.mode} />
      ))}
      {/* Sesudah TaskDetail agar Pengaturan/Vault dari sidebar tampil di atas modal task. */}
      <SettingsModal />
      {/* File manager milik menu Server: diparkir (tetap tersambung, folder tidak hilang) saat pindah menu. */}
      {fm && <FileManager target={fm} hidden={rm.mode !== 'servers'} />}
      <TerminalDialog />
      {unlockOpen && <UnlockDialog />}
      <PromptDialog />
      <Toast />
    </div>
  )
}
