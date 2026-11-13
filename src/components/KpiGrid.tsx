import type { Kpis } from '../lib/data'

export function KpiGrid({ kpis }: { kpis: Kpis }) {
  return (
    <section className="kpi-grid">
      <div className="kpi" style={{ '--accent-c': 'var(--accent-blue)' } as React.CSSProperties}>
        <div className="kpi-title">Total Produk</div>
        <div className="kpi-value">{kpis.totalProduk}</div>
        <div className="kpi-sub">Kategori aplikasi terdaftar</div>
      </div>
      <div className="kpi" style={{ '--accent-c': 'var(--accent-green)' } as React.CSSProperties}>
        <div className="kpi-title">Total Titik Daerah</div>
        <div className="kpi-value">{kpis.totalDaerah}</div>
        <div className="kpi-sub">Entri server terdaftar</div>
      </div>
      <div className="kpi" style={{ '--accent-c': 'var(--accent-amber)' } as React.CSSProperties}>
        <div className="kpi-title">Server Terbanyak</div>
        <div className="kpi-value kpi-small">{kpis.topServer?.name ?? '-'}</div>
        <div className="kpi-sub">{kpis.topServer ? `${kpis.topServer.count} titik (${kpis.topServer.pct}%)` : '-'}</div>
      </div>
      <div className="kpi" style={{ '--accent-c': 'var(--accent-purple)' } as React.CSSProperties}>
        <div className="kpi-title">Database Engine</div>
        <div className="kpi-value kpi-small">MySQL / Oracle</div>
        <div className="kpi-sub">
          {kpis.mysql} MySQL | {kpis.oracle} Oracle
        </div>
      </div>
    </section>
  )
}
