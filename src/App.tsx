import { useEffect, useMemo } from 'react'
import type { ServerItem } from '../shared/types'
import { isReadyEntry } from './lib/hosts'
import { CardsView } from './components/CardsView'
import { FileManager } from './components/FileManager'
import { PromptDialog } from './components/PromptDialog'
import { TerminalDialog } from './components/TerminalDialog'
import { UnlockDialog } from './components/UnlockDialog'
import { VaultButton } from './components/VaultButton'
import { VaultManager } from './components/VaultManager'
import { KpiGrid } from './components/KpiGrid'
import { SettingsDialog } from './components/SettingsDialog'
import { StatsView } from './components/StatsView'
import { TableView } from './components/TableView'
import { Toast } from './components/Toast'
import { Toolbar } from './components/Toolbar'
import { toCsv } from './lib/csv'
import { computeKpis, filterItems, groupByProduct } from './lib/data'
import { useStore } from './store'

const fmtDate = (iso: string) => new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))

export function App() {
  const { ready, settings, dataset, syncing, syncError, settingsOpen, filters, view, theme, vault, entries, unlockOpen, managerOpen, fm } = useStore()
  const { init, sync, openSettings, resetFilters, toggleTheme, exportCsv, refreshVault } = useStore.getState()

  useEffect(() => {
    void init()
  }, [init])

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
  const groups = useMemo(() => groupByProduct(filtered), [filtered])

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
          <span className="muted small">{dataset ? `Terakhir sinkron: ${fmtDate(dataset.syncedAt)}` : 'Belum pernah sinkron'}</span>
          <button onClick={() => void sync()} disabled={syncing}>
            {syncing ? 'Menyinkronkan…' : '🔄 Sinkron'}
          </button>
          <button onClick={() => void exportCsv(toCsv(groups))} disabled={filtered.length === 0} title="Ekspor daftar yang sedang tampil">
            📊 Export CSV
          </button>
          <VaultButton />
          <button onClick={toggleTheme} title="Ganti mode gelap / terang">
            {theme === 'dark' ? '☀️' : '🌙'} Mode
          </button>
          <button onClick={() => openSettings(true)}>⚙️ Pengaturan</button>
        </div>
      </header>

      {syncError && (
        <div className="notice err" role="alert">
          {syncError.message}
          {dataset && ' Menampilkan data tersimpan terakhir.'}
        </div>
      )}

      {items.length === 0 ? (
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

      {settingsOpen && <SettingsDialog settings={settings} />}
      {fm && <FileManager target={fm} />}
      <TerminalDialog />
      {unlockOpen && <UnlockDialog />}
      {managerOpen && <VaultManager />}
      <PromptDialog />
      <Toast />
    </div>
  )
}
