/**
 * Logika inti penanganan satu pesan WA (dipisah dari index.ts agar testable).
 * Teks penghuni di-buffer (gabung bubble beruntun) lalu diproses sekali oleh intake.
 * Non-teks (foto bukti transfer) di-bypass; balasan ke penghuni lewat reply-scheduler (jeda manusiawi).
 */
import { createLogger } from '../../core/logger.js'
import { markSeen } from '../../core/dedup.js'
import { markReadAndTyping, notifyManager, downloadMedia } from '../../core/messenger.js'
import { appendTurn } from '../../core/memory.js'
import { emitActivity, maskPhone } from '../../core/activity.js'
import { config } from '../../core/config.js'
import { createBuffer } from '../../core/conversation-buffer.js'
import { scheduleReply, cancelReply } from '../../core/reply-scheduler.js'
import { handleFlush } from './intake.js'
import type { IncomingMessage } from './parse.js'
import { handleTransferProof } from '../admin-agent/index.js'
import { handleManagerMessage } from '../followup-agent/index.js'

const log = createLogger('WA-Agent')

// Buffer teks per-penghuni: gabungkan bubble beruntun → satu pemrosesan via intake.
const buffer = createBuffer({ quietMs: config.intake.quietMs, onFlush: handleFlush })

const UNSUPPORTED: Record<string, string> = {
  audio: 'Maaf kak, voice note belum bisa kami proses. Ketik aja pesannya ya.',
  document: 'Maaf kak, dokumen belum bisa kami baca otomatis. Boleh ketik intinya di sini ya.',
  sticker: 'Ada yang bisa dibantu, kak?',
  location: 'Makasih lokasinya kak. Ada yang bisa dibantu?',
  contacts: 'Noted kak. Ada yang bisa dibantu?',
  unknown: 'Maaf kak, jenis pesannya belum bisa kami proses. Boleh ketik pesannya ya.',
}

export async function handleIncoming(msg: IncomingMessage): Promise<void> {
  if (!markSeen(msg.id)) {
    log.info(`Pesan dobel diabaikan (id=${msg.id})`)
    return
  }
  emitActivity('whatsapp', `Pesan masuk dari ${maskPhone(msg.from)}`, {
    detail: msg.hasImage ? `[foto] ${msg.text}` : msg.text || `[${msg.kind}]`,
  })
  await markReadAndTyping(msg.id)

  // Manager (owner) → perintah followup, langsung tanpa buffer/jeda.
  if (msg.kind === 'text' && (await handleManagerMessage(msg.from, msg.text))) {
    emitActivity('followup', `Perintah manager: "${msg.text}"`)
    return
  }

  // Pesan baru dari penghuni → batalkan balasan yang masih menunggu jeda,
  // supaya bot mengevaluasi ulang dan tetap membalas sekali (tidak per-bubble).
  cancelReply(msg.from)

  // Teks penghuni → buffer (gabung bubble beruntun, balas sekali via intake).
  if (msg.kind === 'text') {
    buffer.push(msg.from, msg.text, msg.id)
    return
  }

  // Foto → alur bukti transfer (bypass debounce).
  if (msg.kind === 'image') {
    await handleTransfer(msg)
    return
  }

  // Non-teks lain → balasan singkat (tetap lewat scheduler).
  const reply = UNSUPPORTED[msg.kind] ?? UNSUPPORTED.unknown
  scheduleReply(msg.from, reply)
  await appendTurn(msg.from, 'assistant', reply, 'wa')
}

async function handleTransfer(msg: IncomingMessage): Promise<void> {
  if (!msg.hasImage || !msg.imageId) {
    const reply = 'Siap kak, kalau sudah transfer kirim foto/struk buktinya ke sini ya, biar kami cek.'
    scheduleReply(msg.from, reply)
    await appendTurn(msg.from, 'assistant', reply, 'admin')
    return
  }
  const ack = 'Oke kak, bukti transfernya sudah kami terima ya. Sebentar kami cek dulu.'
  scheduleReply(msg.from, ack)
  await appendTurn(msg.from, 'assistant', ack, 'admin')
  try {
    const { base64, mimeType } = await downloadMedia(msg.imageId)
    const mt = mimeType.includes('png') ? 'image/png' : mimeType.includes('webp') ? 'image/webp' : 'image/jpeg'
    await handleTransferProof({ phone: msg.from, imageBase64: base64, mediaType: mt })
  } catch (e) {
    log.error('Gagal unduh/teruskan bukti transfer', e)
    await notifyManager(`⚠️ Ada bukti transfer dari ${msg.from} tapi gagal diunduh. Tolong cek manual.`).catch(() => {})
  }
}
