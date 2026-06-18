/**
 * agents/followup-agent/index.ts
 * Agent Pengingat Tindak-Lanjut: ingatkan owner soal keluhan yang belum di-ACC selesai.
 * Notifikasi real-time saat keluhan masuk tetap di Maintenance Agent; agent ini
 * menambah pengingat berkala + jalur ACC (via WA) untuk owner.
 */
import { createLogger } from '../../core/logger.js'
import { config } from '../../core/config.js'
import { sendText, notifyManager, normalizePhone } from '../../core/messenger.js'
import { emitActivity } from '../../core/activity.js'
import { getAllMaintenance, setMaintenanceStatus } from '../../core/db.js'
import { buildReminderDigest, keluhanBelumSelesai } from './reminder.js'
import { parseManagerCommand } from './commands.js'

const log = createLogger('Followup-Agent')

/** Kirim pengingat keluhan belum selesai ke owner. Mengembalikan jumlah keluhan. */
export async function sendFollowupReminder(): Promise<number> {
  const items = await getAllMaintenance()
  const { urutan, teks } = buildReminderDigest(items)
  if (!teks) {
    log.info('Tidak ada keluhan terbuka — tidak ada pengingat dikirim')
    return 0
  }
  emitActivity('followup', `Mengingatkan ${urutan.length} keluhan belum selesai`, { level: 'warn' })
  await notifyManager(teks).catch(() => {})
  log.info(`Pengingat ${urutan.length} keluhan dikirim ke manager`)
  return urutan.length
}

/**
 * Tangani pesan dari nomor manager sebagai perintah followup.
 * Return true kalau sudah ditangani (caller berhenti); false kalau bukan/abaikan.
 */
export async function handleManagerMessage(from: string, text: string): Promise<boolean> {
  if (!config.managerWaNumber) return false
  if (normalizePhone(from) !== normalizePhone(config.managerWaNumber)) return false

  const cmd = parseManagerCommand(text)
  if (cmd.kind === 'unknown') return false

  const items = await getAllMaintenance().catch(() => [])
  const urutan = keluhanBelumSelesai(items)

  if (cmd.kind === 'list') {
    const { teks } = buildReminderDigest(items)
    await sendText(from, teks ?? 'Sip, nggak ada keluhan yang belum selesai 👍').catch(() => {})
    return true
  }

  // cmd.kind === 'ack'
  let target = cmd.by === 'nomor' ? urutan[cmd.nomor - 1] : undefined
  if (cmd.by === 'kamar') {
    const cocok = urutan.filter((m) => m.kamar === cmd.kamar)
    if (cocok.length === 1) target = cocok[0]
    else if (cocok.length > 1) {
      await sendText(from, `Kamar ${cmd.kamar} ada ${cocok.length} keluhan terbuka. Balas pakai nomornya ya (mis. "selesai 2").`).catch(() => {})
      return true
    }
  }
  if (!target) {
    await sendText(from, 'Hmm, keluhan yang dimaksud nggak ketemu. Ketik "keluhan" buat lihat daftarnya ya.').catch(() => {})
    return true
  }

  try {
    await setMaintenanceStatus(target.id, 'selesai')
    emitActivity('followup', `Keluhan kamar ${target.kamar} ditandai selesai (ACC manager)`, { level: 'success' })
    await sendText(from, `Sip! Keluhan kamar ${target.kamar} (${target.deskripsi}) ditandai selesai ✅`)
  } catch (e) {
    log.error('Gagal set status selesai', e)
    await sendText(from, 'Waduh, gagal update statusnya. Coba lagi sebentar ya.')
  }
  return true
}
