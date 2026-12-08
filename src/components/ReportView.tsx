import { usePointReport, type ReportTab } from '../reportStore'
import { PointReportView } from './PointReportView'
import { SlaReportView } from './SlaReportView'

const TABS: { id: ReportTab; label: string; hint: string }[] = [
  { id: 'sla', label: 'Laporan SLA', hint: 'Pelanggaran SLA per daerah sesuai pedoman' },
  { id: 'points', label: 'Laporan Poin', hint: 'Jumlah Poin per orang dan per daerah' }
]

// Menu Laporan: Laporan SLA dan Laporan Poin disusun dan diekspor terpisah; hasil masing-masing tetap tersimpan saat berpindah tab.
export function ReportView() {
  const tab = usePointReport((s) => s.tab)
  const setTab = usePointReport((s) => s.setTab)
  return (
    <>
      <div className="segmented report-tabs" role="tablist" aria-label="Jenis laporan">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'active' : ''} title={t.hint} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'sla' ? <SlaReportView /> : <PointReportView />}
    </>
  )
}
