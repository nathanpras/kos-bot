/**
 * core/date.ts
 * Util tanggal yang KONSISTEN dengan web kosmanager (Bahasa Indonesia).
 * Format bulan harus sama persis dengan yang dipakai web app, mis. "Juni 2026",
 * karena dipakai untuk mencocokkan field `tagihan.bulan`.
 */

export const MONTHS_FULL = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
] as const

/** Tanggal hari ini format ISO "YYYY-MM-DD". */
export function today(): string {
  return new Date().toISOString().split('T')[0]
}

/** Bulan berjalan format "Juni 2026" (sama dengan kosmanager bulanIni()). */
export function bulanIni(d = new Date()): string {
  return `${MONTHS_FULL[d.getMonth()]} ${d.getFullYear()}`
}

/** Format angka rupiah, mis. 750000 → "Rp750.000". */
export function rupiah(n: number): string {
  return 'Rp' + Math.round(n).toLocaleString('id-ID')
}
