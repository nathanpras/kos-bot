/**
 * agents/maintenance-agent/index.ts
 * Maintenance Agent (teknisi): terima keluhan → kategorisasi → catat → notif manager.
 *
 * Alur (Skenario 2 blueprint):
 *   1. Kenali penghuni & kamar dari nomor WA.
 *   2. Klasifikasi keluhan (ringan/berat) + ringkasan masalah.
 *   3. Catat ke collection `maintenance` (status 'open', prioritas).
 *   4. Notifikasi ke manager dengan detail kamar/masalah/tanggal.
 *
 * Catatan: balasan empati ke penghuni sudah dikirim lebih dulu oleh WhatsApp Agent;
 * di sini fokus pencatatan & notifikasi (bisa kirim update kalau perlu).
 */
import { createLogger } from '../../core/logger.js'
import { notifyManager } from '../../core/messenger.js'
import { writeLog } from '../../core/firebase.js'
import { emitActivity, maskPhone } from '../../core/activity.js'
import { today } from '../../core/date.js'
import { findPenghuniByPhone, getDefaultProperty, addMaintenance } from '../../core/db.js'
import { prioritasOf } from './complaint-handler.js'

const log = createLogger('Maintenance-Agent')

export interface ComplaintResult {
  id: string
  kamar: string
  masalah: string
  kategori: 'ringan' | 'berat'
}

/**
 * Catat keluhan yang sudah dikategorisasi. Best-effort: tidak melempar ke pemanggil.
 * Menerima hasil klasifikasi (kamar, ringkasan, kategori) — tidak lagi mengklasifikasikan sendiri.
 * "cek manual" hanya dikirim kalau DB/Firebase benar-benar gagal.
 */
export async function handleComplaint(opts: {
  phone: string
  kamar: string | null
  ringkasan: string
  kategori: 'ringan' | 'berat'
  perluKonfirmasi?: boolean
}): Promise<ComplaintResult | null> {
  const { phone, ringkasan, kategori, perluKonfirmasi } = opts
  try {
    emitActivity('maintenance', `Mencatat keluhan dari ${maskPhone(phone)}`, { detail: ringkasan })
    const penghuni = await findPenghuniByPhone(phone).catch(() => null)
    const kamar = opts.kamar ?? penghuni?.kamar ?? '?'
    const propertyId = penghuni?.property_id ?? (await getDefaultProperty())?.id ?? ''
    const prioritas = prioritasOf(kategori)
    const tgl = today()

    const id = await addMaintenance({
      kamar, deskripsi: ringkasan, status: 'open', prioritas, tgl,
      property_id: propertyId,
      catatan: `Dilaporkan via WA ${phone}${penghuni ? ` (${penghuni.nama})` : ''}${perluKonfirmasi ? ' [perlu konfirmasi]' : ''}`,
    })

    await writeLog(
      `Keluhan ${kategori} kamar ${kamar}: ${ringkasan} [via Maintenance AI]`,
      kategori === 'berat' ? 'red' : 'amber', propertyId,
    )

    const ikon = kategori === 'berat' ? '🔴' : '🟡'
    await notifyManager(
      `${ikon} *Laporan Maintenance* (${kategori}, prioritas ${prioritas})\n` +
        `Kamar: ${kamar}${penghuni ? ` (${penghuni.nama})` : ''}\n` +
        `Masalah: ${ringkasan}\n` +
        (perluKonfirmasi ? `⚠️ Detail belum 100% pasti, mohon dicek.\n` : '') +
        `Dicatat: ${tgl}\nDari WA: ${phone}`,
    ).catch(() => {})

    log.info(`Keluhan dicatat (${id}) kamar ${kamar} — ${kategori}`)
    emitActivity('maintenance', `Keluhan kamar ${kamar} dicatat (${kategori})`, {
      detail: ringkasan, level: kategori === 'berat' ? 'warn' : 'success',
    })
    return { id, kamar, masalah: ringkasan, kategori }
  } catch (e) {
    log.error('Gagal proses keluhan', e)
    await notifyManager(
      `⚠️ Ada keluhan dari ${phone} (${ringkasan}) tapi sistem gagal mencatatnya. Tolong cek manual.`,
    ).catch(() => {})
    return null
  }
}
