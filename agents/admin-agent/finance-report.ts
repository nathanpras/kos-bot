/**
 * agents/admin-agent/finance-report.ts
 * Rekap keuangan bulanan → dikirim ke manager. Dipicu n8n atau manual.
 */
import { createLogger } from '../../core/logger.js'
import { notifyManager } from '../../core/messenger.js'
import { bulanIni, rupiah, MONTHS_FULL } from '../../core/date.js'
import { getAllTagihan, getAllPengeluaran } from '../../core/db.js'
import type { Tagihan } from '../../core/types.js'

const log = createLogger('Admin-Finance')

/** Ubah "Juni 2026" → { monthIndex: 5, year: 2026 } untuk filter pengeluaran. */
function parseBulan(bulan: string): { monthIndex: number; year: number } | null {
  const [namaBulan, tahun] = bulan.split(' ')
  const idx = MONTHS_FULL.indexOf(namaBulan as (typeof MONTHS_FULL)[number])
  const year = Number(tahun)
  if (idx < 0 || !year) return null
  return { monthIndex: idx, year }
}

function dibayarOf(t: Tagihan): number {
  return Number(t.jumlah_bayar) || (t.status === 'lunas' ? t.jumlah : 0)
}

export interface FinanceReport {
  bulan: string
  pemasukan: number
  pengeluaran: number
  saldo: number
  jumlahLunas: number
  jumlahBelum: number
}

/** Susun rekap untuk satu bulan (default: bulan berjalan). */
export async function buildMonthlyReport(bulan = bulanIni()): Promise<FinanceReport> {
  const [tagihan, pengeluaran] = await Promise.all([getAllTagihan(), getAllPengeluaran()])

  const tagihanBulan = tagihan.filter((t) => t.bulan === bulan)
  const pemasukan = tagihanBulan.reduce((s, t) => s + dibayarOf(t), 0)
  const jumlahLunas = tagihanBulan.filter((t) => t.status === 'lunas').length
  const jumlahBelum = tagihanBulan.filter((t) => t.status !== 'lunas').length

  const parsed = parseBulan(bulan)
  const pengeluaranBulan = parsed
    ? pengeluaran.filter((p) => {
        const d = new Date(p.tgl)
        return d.getMonth() === parsed.monthIndex && d.getFullYear() === parsed.year
      })
    : []
  const totalPengeluaran = pengeluaranBulan.reduce((s, p) => s + Number(p.jumlah || 0), 0)

  return {
    bulan,
    pemasukan,
    pengeluaran: totalPengeluaran,
    saldo: pemasukan - totalPengeluaran,
    jumlahLunas,
    jumlahBelum,
  }
}

/** Susun teks rekap yang ramah dibaca di WA. */
export function formatReport(r: FinanceReport): string {
  return [
    `📊 *Rekap Keuangan Kos — ${r.bulan}*`,
    ``,
    `Pemasukan : ${rupiah(r.pemasukan)}`,
    `Pengeluaran: ${rupiah(r.pengeluaran)}`,
    `Saldo     : ${rupiah(r.saldo)}`,
    ``,
    `Tagihan lunas: ${r.jumlahLunas}`,
    `Belum lunas  : ${r.jumlahBelum}`,
  ].join('\n')
}

/** Susun + kirim rekap ke manager. */
export async function sendMonthlyReport(bulan = bulanIni()): Promise<FinanceReport> {
  const r = await buildMonthlyReport(bulan)
  await notifyManager(formatReport(r)).catch(() => {})
  log.info(`Rekap ${bulan} dikirim ke manager`, r)
  return r
}
