import {
  BarChart3,
  LayoutDashboard,
  ListChecks,
  Lock,
  LockOpen,
  Moon,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Server,
  Settings,
  Sun,
  type LucideIcon
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNotes } from '../notesStore'
import { useUpdate } from '../updateStore'
import { useRm, type Mode } from '../rmStore'
import { useStore } from '../store'

const fmtLeft = (ms: number) => {
  const s = Math.ceil(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

interface NavItem {
  id: Mode
  label: string
  hint: string
  Icon: LucideIcon
}

const NAV: NavItem[] = [
  { id: 'home', label: 'Dashboard', hint: 'Ringkasan task, SLA, server, dan vault', Icon: LayoutDashboard },
  { id: 'servers', label: 'Server', hint: 'Katalog akses server & database per produk', Icon: Server },
  { id: 'tasks', label: 'Tugas', hint: 'Tugas Redmine dan pemantauan SLA', Icon: ListChecks },
  { id: 'report', label: 'Laporan SLA', hint: 'Laporan SLA per daerah dan ekspor Excel', Icon: BarChart3 },
  { id: 'notes', label: 'Catatan', hint: 'Catatan pribadi', Icon: NotebookPen }
]

// Navigasi utama di sisi kiri. Bisa diciutkan menjadi ikon saja (tersimpan per komputer).
export function Sidebar({ taskCount, taskAlert }: { taskCount: number | null; taskAlert: boolean }) {
  const mode = useRm((s) => s.mode)
  const collapsed = useRm((s) => s.navCollapsed)
  const { setMode, toggleNav } = useRm.getState()
  const theme = useStore((s) => s.theme)
  const vault = useStore((s) => s.vault)
  const vaultAt = useStore((s) => s.vaultAt)
  const { toggleTheme, openSettings, openVault } = useStore.getState()
  const unlocked = !!vault?.unlocked
  const upd = useUpdate((s) => s.state)
  const checkUpdate = useUpdate((s) => s.check)
  const updBusy = upd?.status === 'checking' || upd?.status === 'downloading'
  const updReady = upd?.status === 'downloaded' || (upd?.status === 'available' && !!upd.portable)
  const updDev = upd?.status === 'disabled'
  const updTitle = !upd
    ? ''
    : updDev
      ? `Versi ${upd.current} (mode pengembangan). Pemeriksaan pembaruan hanya berjalan di aplikasi hasil instalasi.`
      : updReady
        ? `Versi ${upd.latest} tersedia (lihat banner di atas halaman)`
        : `Versi ${upd.current}. Klik untuk memeriksa pembaruan.` +
          (upd.checkedAt ? ` Terakhir diperiksa ${new Date(upd.checkedAt).toLocaleString('id-ID')}.` : '')
  const noteCount = useNotes((s) => (s.loaded ? s.notes.filter((n) => !n.archived && (n.title.trim() || n.body.trim())).length : 0))
  const [, tick] = useState(0)

  // Hitung mundur auto-lock vault.
  useEffect(() => {
    if (!unlocked) return
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [unlocked])
  const left = unlocked && vault ? Math.max(0, vault.msLeft - (Date.now() - vaultAt)) : 0

  return (
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`} aria-label="Menu utama">
      <div className="side-brand">
        <div className="brand-icon">D</div>
        {!collapsed && (
          <div className="side-brand-text">
            <b>Dashboard Akses</b>
            <span className="muted small">Task Daerah &amp; Server</span>
          </div>
        )}
        <button
          className="side-collapse"
          onClick={toggleNav}
          title={collapsed ? 'Lebarkan menu' : 'Ciutkan menu'}
          aria-label={collapsed ? 'Lebarkan menu' : 'Ciutkan menu'}
        >
          {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
        </button>
      </div>

      <nav className="side-nav">
        {NAV.map(({ id, label, hint, Icon }) => (
          <button
            key={id}
            className={`side-item ${mode === id ? 'active' : ''}`}
            aria-current={mode === id ? 'page' : undefined}
            title={collapsed ? `${label}: ${hint}` : hint}
            onClick={() => setMode(id)}
          >
            <Icon />
            {!collapsed && <span className="side-label">{label}</span>}
            {id === 'notes' && noteCount > 0 && (
              <span className="side-badge" title={`${noteCount} catatan aktif (tanpa arsip)`}>
                {noteCount}
              </span>
            )}
            {id === 'tasks' && taskCount !== null && (
              <span className={`side-badge ${taskAlert ? 'bad' : ''}`} title={taskAlert ? 'Ada task lewat jatuh tempo atau SLA' : 'Task giliran saya'}>
                {taskCount}
              </span>
            )}
          </button>
        ))}
      </nav>

      <div className="side-foot">
        <button
          className={`side-item ${unlocked ? 'vault-open' : ''}`}
          onClick={openVault}
          title={unlocked ? 'Vault terbuka. Klik untuk mengelola kredensial.' : 'Vault terkunci. Klik untuk membuka.'}
        >
          {unlocked ? <LockOpen /> : <Lock />}
          {!collapsed && <span className="side-label">Vault{unlocked ? ` (${fmtLeft(left)})` : ''}</span>}
        </button>
        <button className="side-item" onClick={toggleTheme} title="Ganti mode gelap / terang">
          {theme === 'dark' ? <Sun /> : <Moon />}
          {!collapsed && <span className="side-label">{theme === 'dark' ? 'Mode terang' : 'Mode gelap'}</span>}
        </button>
        <button className="side-item" onClick={() => openSettings(true, mode === 'tasks' || mode === 'report' ? 'task' : 'server')} title="Pengaturan">
          <Settings />
          {!collapsed && <span className="side-label">Pengaturan</span>}
        </button>
        {upd && (
          <button className="side-item side-version" onClick={() => void checkUpdate()} disabled={updBusy} title={updTitle}>
            <RefreshCw className={updBusy ? 'spin' : ''} />
            {!collapsed && (
              <span className="side-label">
                {upd.status === 'checking'
                  ? 'Memeriksa…'
                  : upd.status === 'downloading'
                    ? `Mengunduh ${upd.percent ?? 0}%`
                    : `Versi ${upd.current}${updDev ? ' (dev)' : ''}`}
              </span>
            )}
            {updReady && <span className="side-badge">Baru</span>}
          </button>
        )}
      </div>
    </aside>
  )
}
