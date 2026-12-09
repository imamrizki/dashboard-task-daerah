// Nama hasil salin bila nama aslinya sudah ada di folder tujuan (menyalin di folder yang sama):
// "a.php" -> "a (salinan).php" -> "a (salinan 2).php"; folder dan dotfile tanpa pemisahan ekstensi.
export function copyName(name: string, taken: (n: string) => boolean, dir = false): string {
  const dot = dir ? -1 : name.lastIndexOf('.')
  const base = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  for (let i = 1; i < 10_000; i++) {
    const n = `${base} (salinan${i === 1 ? '' : ` ${i}`})${ext}`
    if (!taken(n)) return n
  }
  throw new Error('Tidak ada nama salinan yang tersedia.')
}

// Kutip satu argumen untuk shell POSIX (sh/bash): 'a'\''b'.
export const shellQuote = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`
