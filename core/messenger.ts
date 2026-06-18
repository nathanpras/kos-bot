/**
 * core/messenger.ts
 * SEMUA pengiriman pesan WA keluar lewat sini — sekarang via Baileys (tidak resmi).
 * Menghormati DRY_RUN: kalau true, pesan tidak benar-benar dikirim, hanya di-log.
 * Signature fungsi dijaga sama seperti versi Cloud API agar agent lain tak berubah.
 */
import { config } from './config.js'
import { createLogger } from './logger.js'
import { getSock, jidFor, getRecent, downloadRecentMedia } from './whatsapp-baileys.js'

const log = createLogger('Messenger')

/** Normalisasi nomor: hapus non-digit, ubah awalan 0 jadi 62. */
export function normalizePhone(no_hp: string): string {
  let phone = (no_hp ?? '').replace(/\D/g, '')
  if (phone.startsWith('0')) phone = '62' + phone.substring(1)
  return phone
}

export function isValidPhone(no_hp: string): boolean {
  return normalizePhone(no_hp).length >= 8
}

/** Kirim pesan teks ke satu nomor WA. */
export async function sendText(to: string, body: string): Promise<void> {
  const phone = normalizePhone(to)
  if (!isValidPhone(phone)) {
    log.warn(`Nomor tidak valid, batal kirim: "${to}"`)
    return
  }

  if (config.dryRun) {
    log.info(`[DRY_RUN] → ${phone}:\n${body}`)
    return
  }

  try {
    const jid = jidFor(phone)
    await getSock().sendMessage(jid, { text: body })
    log.info(`Terkirim → ${jid}`)
  } catch (e) {
    log.error(`Gagal kirim WA ke ${phone}`, e)
    throw e
  }
}

/**
 * Tandai pesan sudah dibaca + tampilkan indikator "mengetik…" ke penghuni.
 * Best-effort: error diabaikan; dilewati saat DRY_RUN atau pesan tak ada di cache.
 */
export async function markReadAndTyping(messageId: string): Promise<void> {
  if (!messageId || config.dryRun) return
  const ctx = getRecent(messageId)
  if (!ctx) {
    log.warn(`markRead dilewati: pesan ${messageId} tidak ada di cache`)
    return
  }
  try {
    await getSock().readMessages([ctx.key])
    await getSock().sendPresenceUpdate('composing', ctx.jid)
    log.info(`markRead+typing OK → ${ctx.jid}`)
  } catch (e) {
    log.warn(`Gagal markRead/typing (diabaikan) → ${ctx.jid}`, e)
  }
}

/** Tampilkan indikator "mengetik…" ke `to` (best-effort, dilewati saat DRY_RUN). */
export async function sendTyping(to: string): Promise<void> {
  if (config.dryRun) return
  try {
    await getSock().sendPresenceUpdate('composing', jidFor(normalizePhone(to)))
  } catch (e) {
    log.warn('Gagal kirim typing (diabaikan)', e)
  }
}

/** Kirim pesan ke manager (kamu). Shortcut yang sering dipakai agent. */
export async function notifyManager(body: string): Promise<void> {
  if (!config.managerWaNumber) {
    log.warn('MANAGER_WA_NUMBER belum diisi — notifikasi manager dilewati')
    return
  }
  await sendText(config.managerWaNumber, body)
}

/**
 * Ambil media (foto) bukti transfer → base64. Pada Baileys, media diunduh dari
 * pesan asli yang sudah disimpan di cache (lihat whatsapp-baileys.ts).
 */
export async function downloadMedia(mediaId: string): Promise<{ base64: string; mimeType: string }> {
  return downloadRecentMedia(mediaId)
}
