/**
 * agents/maintenance-agent/schedule.ts
 * Jadwal servis berkala. Dipicu n8n (cron tiap 2 bulan) atau CLI.
 *
 * sendAcMaintenanceNotice(): kirim WA ke semua penghuni soal jadwal cuci AC,
 * lalu kirim ringkasan ke manager.
 */
import { createLogger } from '../../core/logger.js'
import { sendText, notifyManager } from '../../core/messenger.js'
import { emitActivity } from '../../core/activity.js'
import { getAllPenghuni } from '../../core/db.js'

const log = createLogger('Maintenance-Schedule')

/**
 * Kirim pemberitahuan jadwal cuci AC ke semua penghuni.
 * @param perkiraanTanggal teks perkiraan tanggal kedatangan teknisi (mis. "minggu depan").
 */
export async function sendAcMaintenanceNotice(
  perkiraanTanggal = 'minggu depan',
): Promise<{ terkirim: number; dilewati: number }> {
  log.info('Mulai broadcast jadwal cuci AC')
  emitActivity('maintenance', 'Broadcast jadwal cuci AC ke semua kamar')
  const penghuni = await getAllPenghuni()

  let terkirim = 0
  let dilewati = 0
  for (const p of penghuni) {
    if (!p.hp) {
      dilewati++
      continue
    }
    const pesan =
      `Halo kak ${p.nama}! 🛠️ Info ya, ${perkiraanTanggal} ada jadwal cuci AC rutin ` +
      `untuk semua kamar. Teknisinya akan datang sekitar waktu itu. ` +
      `Kalau kamar ${p.kamar} ada waktu yang tidak bisa ditinggal, kabarin kami ya. Makasih kak! 🙏`
    try {
      await sendText(p.hp, pesan)
      terkirim++
    } catch {
      dilewati++
    }
  }

  const ringkas = `Broadcast jadwal cuci AC: ${terkirim} terkirim, ${dilewati} dilewati.`
  log.info(ringkas)
  emitActivity('maintenance', 'Broadcast jadwal AC selesai', { detail: ringkas, level: 'success' })
  await notifyManager(`🛠️ ${ringkas} (perkiraan: ${perkiraanTanggal})`).catch(() => {})
  return { terkirim, dilewati }
}
