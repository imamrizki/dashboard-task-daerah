import { FileDown, ListChecks, Moon, RefreshCw, Server, Settings, Sun } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import type { ServerItem } from '../shared/types'
import { isReadyEntry } from './lib/hosts'
import { CardsView } from './components/CardsView'
import { FileManager } from './components/FileManager'
import { PromptDialog } from './components/PromptDialog'
import { TerminalDialog } from './components/TerminalDialog'
import { UnlockDialog } from './components/UnlockDialog'
import { VaultButton } from './components/VaultButton'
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
import { countByKey } from './lib/tasks'
import { useTaskRows } from './lib/useTaskRows'
import { useRm } from './rmStore'
import { useStore } from './store'

const fmtDate = (iso: string) => new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))

export function App() {
  const { ready, settings, dataset, syncing, syncError, filters, view, theme, vault, entries, unlockOpen, fm } = useStore()
  const { init, sync, openSettings, resetFilters, toggleTheme, exportCsv, refreshVault } = useStore.getState()

  const rm = useRm()
  const taskRows = useTaskRows()

  useEffect(() => {
    void init()
    void useRm.getState().init()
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
  const isReady = useMemo(
    () => (vault?.unlocked ? (i: ServerItem) => !!i.hostId && isReadyEntry(entries[i.hostId]) : undefined),
    [vault?.unlocked, entries]
  )
  const filtered = useMemo(() => filterItems(items, filters, isReady), [items, filters, isReady])
  const myOpen = useMemo(() => taskRows.filter((r) => r.bucket === 'mine'), [taskRows])
  const myOverdue = myOpen.filter((r) => r.overdue).length
  const groups = useMemo(() => groupByProduct(filtered), [filtered])

  // Tinggi header (bisa membungkus baris) dipakai filter task agar menempel tepat di bawahnya saat scroll.
  useEffect(() => {
    const el = document.querySelector('.topbar')
    if (!el) return
    const set = () => document.documentElement.style.setProperty('--topbar-h', `${el.getBoundingClientRect().height}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ready, settings])

  if (!ready || !settings) return <div className="center">Memuat…</div>

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">D</div>
          <div>
            <h1>Dashboard Akses Daerah &amp; Server</h1>
            <p className="muted">Katalog koneksi database &amp; server SSH per produk</p>
          </div>
        </div>
        <div className="header-actions">
          <div className="segmented" role="tablist" aria-label="Menu utama">
            <button role="tab" aria-selected={rm.mode === 'servers'} className={rm.mode === 'servers' ? 'active' : ''} onClick={() => rm.setMode('servers')}>
              <Server /> Server
            </button>
            <button role="tab" aria-selected={rm.mode === 'tasks'} className={rm.mode === 'tasks' ? 'active' : ''} onClick={() => rm.setMode('tasks')}>
              <ListChecks /> Task
              {rm.state?.configured && (
                <span className={`tab-badge ${myOverdue > 0 ? 'bad' : ''}`} title={myOverdue > 0 ? `${myOverdue} lewat jatuh tempo` : 'Task giliran saya'}>
                  {myOpen.length}
                </span>
              )}
            </button>
          </div>
          {rm.mode === 'servers' && (
            <>
              <span className="muted small">{dataset ? `Terakhir sinkron: ${fmtDate(dataset.syncedAt)}` : 'Belum pernah sinkron'}</span>
              <button onClick={() => void sync()} disabled={syncing}>
                <RefreshCw className={syncing ? 'spin' : ''} />
                {syncing ? 'Menyinkronkan…' : 'Sinkron'}
              </button>
              <button onClick={() => void exportCsv(toCsv(groups))} disabled={filtered.length === 0} title="Ekspor daftar yang sedang tampil">
                <FileDown /> Export CSV
              </button>
            </>
          )}
          <VaultButton />
          <button onClick={toggleTheme} title="Ganti mode gelap / terang">
            {theme === 'dark' ? <Sun /> : <Moon />} Mode
          </button>
          <button onClick={() => openSettings(true, rm.mode === 'tasks' ? 'task' : 'server')}>
            <Settings /> Pengaturan
          </button>
        </div>
      </header>

      {rm.mode === 'servers' && syncError && !dataset && (
        <div className="notice err" role="alert">
          {syncError.message}
        </div>
      )}

      {rm.mode === 'tasks' ? (
        <TasksView />
      ) : items.length === 0 ? (
        <div className="empty">
          <h3>{syncing ? 'Mengambil data…' : 'Belum ada data'}</h3>
          {!syncing && <p className="muted">Atur endpoint dan credential di Pengaturan, lalu sinkron.</p>}
        </div>
      ) : (
        <>
          <KpiGrid kpis={kpis} />
          <Toolbar items={items} filtered={filtered} />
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

      <SettingsModal />
      {rm.detailId !== null && <TaskDetail key={rm.detailId} id={rm.detailId} />}
      {fm && <FileManager target={fm} />}
      <TerminalDialog />
      {unlockOpen && <UnlockDialog />}
      <PromptDialog />
      <Toast />
    </div>
  )
}
