import { useEffect, useMemo, useState } from 'react'
import { SettingsDialog } from './components/SettingsDialog'
import { useStore } from './store'

const fmtDate = (iso: string) =>
  new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))

export function App() {
  const { ready, settings, dataset, syncing, syncError, settingsOpen, init, sync, openSettings } = useStore()
  const [query, setQuery] = useState('')
  const [product, setProduct] = useState('ALL')

  useEffect(() => {
    void init()
  }, [init])

  const items = dataset?.items ?? []
  const products = useMemo(() => [...new Set(items.map((i) => i.produk))].sort(), [items])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return items.filter((i) => {
      if (product !== 'ALL' && i.produk !== product) return false
      if (!q) return true
      return [i.kota_kabupaten, i.kode_area, i.produk, i.versi, i.server, i.ssh?.host, i.db?.host]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    })
  }, [items, query, product])

  if (!ready || !settings) return <div className="center">Memuat…</div>

  return (
    <div className="app">
      <header>
        <h1>Dashboard Akses Daerah &amp; Server</h1>
        <div className="header-actions">
          <span className="muted">{dataset ? `Terakhir sinkron: ${fmtDate(dataset.syncedAt)}` : 'Belum pernah sinkron'}</span>
          <button onClick={() => void sync()} disabled={syncing}>
            {syncing ? 'Menyinkronkan…' : 'Sinkron ulang'}
          </button>
          <button onClick={() => openSettings(true)}>Pengaturan</button>
        </div>
      </header>

      {syncError && (
        <div className="notice err" role="alert">
          {syncError.message}
          {dataset && ' Menampilkan data tersimpan terakhir.'}
        </div>
      )}

      <section className="toolbar">
        <input placeholder="Cari daerah, kode area, produk, host…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select value={product} onChange={(e) => setProduct(e.target.value)}>
          <option value="ALL">Semua produk</option>
          {products.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <span className="muted">
          {filtered.length} dari {items.length} entri
        </span>
      </section>

      {items.length === 0 ? (
        <div className="center muted">{syncing ? 'Mengambil data…' : 'Belum ada data. Atur endpoint di Pengaturan lalu sinkron.'}</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Daerah</th>
                <th>Kode</th>
                <th>Produk</th>
                <th>Versi</th>
                <th>Server</th>
                <th>SSH</th>
                <th>DB</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((i) => (
                <tr key={i.id}>
                  <td>{i.kota_kabupaten}</td>
                  <td>{i.kode_area}</td>
                  <td>{i.produk}</td>
                  <td>{i.versi}</td>
                  <td>{i.server}</td>
                  <td className="mono">{i.ssh ? `${i.ssh.host}:${i.ssh.port}` : '—'}</td>
                  <td className="mono">{i.db ? `${i.db.host}:${i.db.port}` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {settingsOpen && <SettingsDialog settings={settings} />}
    </div>
  )
}
