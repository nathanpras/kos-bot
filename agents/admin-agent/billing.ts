/**
 * agents/admin-agent/billing.ts
 * Kelola tagihan & reminder. Dipicu n8n (cron tgl 1) atau manual.
 *
 * - sendBillingReminders(): kirim WA personal ke tiap penghuni yang belum lunas.
 * - escalateTunggakan(): eskalasi ke manager untuk tagihan telat > N hari.
 */
import { createLogger } from '../../core/logger.js'
import { sendText, notifyManager } from '../../core/messenger.js'
import { emitActivity } from '../../core/activity.js'
import { bulanIni, today, rupiah } from '../../core/date.js'
import {
  getAllPenghuni,
  getTagihanBelum,
  getAllTagihan,
} from '../../core/db.js'
import type { Penghuni } from '../../core/types.js'

const log = createLogger('Admin-Billing')

/** Peta nama penghuni → data penghuni (untuk ambil nomor WA). */
function indexByName(list: Penghuni[]): Map<string, Penghuni> {
  const m = new Map<string, Penghuni>()
  for (const p of list) m.set(p.nama.trim().toLowerCase(), p)
  return m
}

/**
 * Kirim reminder tagihan untuk satu bulan (default: bulan berjalan).
 * Mengembalikan ringkasan jumlah terkirim/dilewati.
 */
export async function sendBillingReminders(bulan = bulanIni()): Promise<{
  terkirim: number
  dilewati: number
}> {
  log.info(`Mulai reminder tagihan bulan ${bulan}`)
  emitActivity('admin', `Mengirim reminder tagihan ${bulan}`)
  const [penghuni, tagihanBelum] = await Promise.all([
    getAllPenghuni(),
    getTagihanBelum(bulan),
  ])
  const byName = indexByName(penghuni)

  let terkirim = 0
  let dilewati = 0
  for (const t of tagihanBelum) {
    const p = byName.get(t.penghuni.trim().toLowerCase())
    if (!p || !p.hp) {
      log.warn(`Lewati: penghuni "${t.penghuni}" tidak punya nomor WA`)
      dilewati++
      continue
    }
    const sisa = t.jumlah - (Number(t.jumlah_bayar) || 0)
    const pesan =
      `Halo kak ${p.nama}! Selamat pagi 🌤️ Reminder ya, tagihan kos kamar ${t.kamar} ` +
      `bulan ${t.bulan} sebesar ${rupiah(sisa)} belum kami terima nih. ` +
      `Kalau sudah transfer, kirim aja buktinya ke sini. Makasih banyak kak! 🙏`
    try {
      await sendText(p.hp, pesan)
      terkirim++
    } catch {
      dilewati++
    }
  }

  const ringkas = `Reminder tagihan ${bulan}: ${terkirim} terkirim, ${dilewati} dilewati.`
  log.info(ringkas)
  emitActivity('admin', 'Reminder tagihan selesai', { detail: ringkas, level: 'success' })
  await notifyManager(`📨 ${ringkas}`).catch(() => {})
  return { terkirim, dilewati }
}

/**
 * Eskalasi tunggakan: tagihan dengan jatuh_tempo lewat > maxHari dan belum lunas.
 * Default 5 hari (sesuai blueprint).
 */
export async function escalateTunggakan(maxHari = 5): Promise<number> {
  const all = await getAllTagihan()
  const hariIni = new Date(today())
  const telat = all.filter((t) => {
    if (t.status === 'lunas' || !t.jatuh_tempo) return false
    const due = new Date(t.jatuh_tempo)
    const selisihHari = Math.floor((hariIni.getTime() - due.getTime()) / 86_400_000)
    return selisihHari > maxHari
  })

  if (telat.length === 0) {
    log.info('Tidak ada tunggakan > batas hari')
    return 0
  }
  const baris = telat
    .map((t) => `• ${t.penghuni} (kamar ${t.kamar}) — ${t.bulan}, jatuh tempo ${t.jatuh_tempo}`)
    .join('\n')
  await notifyManager(
    `🔴 Tunggakan > ${maxHari} hari (${telat.length} tagihan):\n${baris}`,
  ).catch(() => {})
  log.info(`Eskalasi ${telat.length} tunggakan ke manager`)
  return telat.length
}
