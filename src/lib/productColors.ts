// Warna aksen per produk (sama dengan dashboard lama). Produk baru mendapat warna dari hash namanya.
const KNOWN: Record<string, string> = {
  BPHTB: '#38bdf8',
  'PBB-P2': '#34d399',
  PDL: '#fbbf24',
  'RETRIBUSI GENERIK': '#c084fc',
  'RETRIBUSI PASAR': '#f472b6',
  SISMIOP: '#22d3ee',
  'KARTU JAKARTA PINTAR': '#fb7185',
  'V-TAX DASHBOARD PAJAK DAERAH': '#818cf8',
  'DASHBOARD MONITORING': '#2dd4bf',
  GIS: '#a3e635',
  'RETRIBUSI DAMKAR': '#f87171',
  '9-PAJAK DAERAH': '#fb923c',
  'RETRIBUSI SAMPAH': '#86efac',
  'E-SIGN': '#e879f9',
  'V-TAX WEB PELAYANAN': '#60a5fa',
  'PENDATAAN PBB-P2 (DB)': '#facc15',
  'PENDATAAN PBB-P2 (APP)': '#94a3b8'
}

export function productColor(name: string): string {
  const known = KNOWN[name]
  if (known) return known
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360
  return `hsl(${h} 70% 60%)`
}
