/**
 * core/whatsapp-baileys.ts
 * Transport WhatsApp via Baileys (TIDAK RESMI) — pengganti WhatsApp Cloud API.
 * Konek lewat scan QR (linked device), gratis, pakai nomor sendiri, tanpa Meta/token/webhook.
 *
 * CATATAN: Baileys melanggar ToS WhatsApp → ada risiko nomor diblokir. Dipakai sadar risiko.
 */
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  downloadMediaMessage,
  proto,
} from '@whiskeysockets/baileys'
import type { WASocket } from '@whiskeysockets/baileys'
import { Boom } from '@hapi/boom'
import qrcode from 'qrcode-terminal'
import pino from 'pino'
import { resolve } from 'node:path'
import { createLogger } from './logger.js'
import { rememberContact } from './contacts.js'
import { cancelAllReplies } from './reply-scheduler.js'
import { emitActivity } from './activity.js'
import type { IncomingMessage, MsgKind } from '../agents/whatsapp-agent/parse.js'

const log = createLogger('Baileys')
const silent = pino({ level: 'silent' })

let sock: WASocket | null = null

type BotState = 'connected' | 'connecting' | 'disconnected'
let botState: BotState = 'disconnected'
let connectedSince: string | null = null
let intentionalStop = false
let lastOnMessage: ((m: IncomingMessage) => Promise<void>) | null = null

function setState(s: BotState): void {
  if (botState === s) return
  botState = s
  if (s === 'connected') { connectedSince = new Date().toISOString(); emitActivity('system', 'Bot WhatsApp tersambung', { level: 'success' }) }
  if (s === 'disconnected') { connectedSince = null; emitActivity('system', 'Bot WhatsApp terputus', { level: 'warn' }) }
}

export function getBotStatus(): { state: BotState; connectedSince: string | null } {
  return { state: botState, connectedSince }
}

// Cache pesan masuk terbaru (id → konteks) untuk markRead/typing/unduh media.
type Ctx = { key: proto.IMessageKey; jid: string; raw: proto.IWebMessageInfo }
const recent = new Map<string, Ctx>()
function remember(id: string, ctx: Ctx): void {
  recent.set(id, ctx)
  if (recent.size > 500) recent.delete(recent.keys().next().value as string)
}
export function getRecent(id: string): Ctx | undefined {
  return recent.get(id)
}

export function getSock(): WASocket {
  if (!sock) throw new Error('WhatsApp (Baileys) belum tersambung')
  return sock
}

/** JID WhatsApp dari nomor (digits) → "62xxx@s.whatsapp.net". */
export function toJid(phone: string): string {
  return `${phone}@s.whatsapp.net`
}

// Map id-pengirim (yang dipakai agent sebagai `from`) → JID asli (@lid atau @s.whatsapp.net).
// PENTING: pesan masuk bisa pakai format @lid (privasi WhatsApp). Balasan WAJIB ke JID asli ini;
// kalau ditebak jadi `nomor@s.whatsapp.net`, balasan tidak akan sampai.
const replyJidMap = new Map<string, string>()
export function rememberReplyJid(fromId: string, jid: string): void {
  replyJidMap.set(fromId, jid)
}
/** JID tujuan saat membalas `to`. Pakai JID asli kalau dia pernah kirim pesan; else anggap nomor telepon. */
export function jidFor(to: string): string {
  return replyJidMap.get(to) ?? toJid(to)
}

/**
 * Identitas pengirim (nomor telepon) dari key pesan, dipakai untuk kenali penghuni & memori.
 * Saat pesan datang dengan addressing @lid (privasi WhatsApp), `remoteJid` BUKAN nomor telepon —
 * nomor aslinya ada di `remoteJidAlt` (PN). Kalau WA menyembunyikan PN, pakai LID apa adanya
 * sebagai identitas (balasan tetap sampai lewat replyJidMap, tapi penghuni mungkin tak dikenali).
 */
function senderIdentity(key: proto.IMessageKey): string {
  const jid = key.remoteJid ?? ''
  const alt = (key as { remoteJidAlt?: string }).remoteJidAlt
  const phoneJid = jid.endsWith('@lid') && alt?.endsWith('@s.whatsapp.net') ? alt : jid
  return phoneJid.split('@')[0]
}

function baileysToIncoming(m: proto.IWebMessageInfo): IncomingMessage | null {
  if (!m.key) return null
  const jid = m.key.remoteJid ?? ''
  // Abaikan grup/status/broadcast/channel; terima DM (@s.whatsapp.net atau @lid).
  if (jid.endsWith('@g.us') || jid.endsWith('@broadcast') || jid.endsWith('@newsletter') || jid === 'status@broadcast') {
    return null
  }
  const from = senderIdentity(m.key)
  const id = m.key.id ?? ''
  // Buka bungkus ephemeral/viewOnce kalau ada.
  const msg = m.message?.ephemeralMessage?.message ?? m.message?.viewOnceMessage?.message ?? m.message
  if (!msg) return null

  if (msg.imageMessage) {
    return { id, from, text: msg.imageMessage.caption ?? '', kind: 'image', hasImage: true, imageId: id }
  }
  const text = msg.conversation ?? msg.extendedTextMessage?.text ?? ''
  if (text) return { id, from, text, kind: 'text', hasImage: false }

  let kind: MsgKind = 'unknown'
  if (msg.audioMessage) kind = 'audio'
  else if (msg.documentMessage) kind = 'document'
  else if (msg.stickerMessage) kind = 'sticker'
  else if (msg.locationMessage) kind = 'location'
  else if (msg.contactMessage || msg.contactsArrayMessage) kind = 'contacts'
  return { id, from, text: '', kind, hasImage: false }
}

export async function startWhatsApp(onMessage: (m: IncomingMessage) => Promise<void>): Promise<void> {
  lastOnMessage = onMessage
  intentionalStop = false
  await connect(onMessage)
}

/** Sambungkan lagi setelah di-stop (auth tersimpan → tanpa QR ulang). */
export async function resumeWhatsApp(): Promise<void> {
  if (botState === 'connected' || botState === 'connecting') return
  if (!lastOnMessage) { log.warn('resumeWhatsApp dipanggil sebelum startWhatsApp'); return }
  intentionalStop = false
  await connect(lastOnMessage)
}

/** Putuskan koneksi WhatsApp (TANPA logout → auth tetap). Bot benar-benar offline. */
export async function stopWhatsApp(): Promise<void> {
  intentionalStop = true
  cancelAllReplies()
  const s = sock
  sock = null
  try {
    await s?.end(new Error('stop'))
  } catch (e) {
    log.warn('Error saat stop (diabaikan)', e)
  }
  setState('disconnected')
}

/** Keputusan auto-reconnect: jangan kalau stop disengaja atau logout. Dipisah agar bisa dites. */
export function shouldReconnect(code: number | undefined, stopped: boolean): boolean {
  if (stopped) return false
  return code !== DisconnectReason.loggedOut
}

async function connect(onMessage: (m: IncomingMessage) => Promise<void>): Promise<void> {
  setState('connecting')
  let thisSock: WASocket
  try {
    const { state, saveCreds } = await useMultiFileAuthState(resolve(process.cwd(), 'data', 'baileys-auth'))
    thisSock = makeWASocket({ auth: state, logger: silent })
    sock = thisSock
    thisSock.ev.on('creds.update', saveCreds)
  } catch (e) {
    // Penting: jangan terjebak di 'connecting' kalau gagal sambung (biar bisa di-retry).
    setState('disconnected')
    throw e
  }
  thisSock.ev.on('contacts.upsert', (cs) => cs.forEach((c) => rememberContact(c as any)))
  thisSock.ev.on('contacts.update', (cs) => cs.forEach((c) => rememberContact(c as any)))
  thisSock.ev.on('messaging-history.set', ({ contacts }) => contacts?.forEach((c) => rememberContact(c as any)))

  thisSock.ev.on('connection.update', (u) => {
    if (sock !== thisSock) return // socket ini sudah digantikan/ditutup → abaikan
    const { connection, lastDisconnect, qr } = u
    if (qr) {
      log.info('Scan QR ini dari WhatsApp HP (Settings → Linked Devices → Link a Device):')
      qrcode.generate(qr, { small: true })
    }
    if (connection === 'open') setState('connected')
    if (connection === 'close') {
      const code = (lastDisconnect?.error as Boom)?.output?.statusCode
      setState('disconnected')
      if (!shouldReconnect(code, intentionalStop)) {
        if (intentionalStop) log.info('Koneksi ditutup (stop disengaja).')
        else log.error('WhatsApp logout — hapus folder data/baileys-auth lalu jalankan ulang untuk scan QR baru.')
        return
      }
      log.warn(`Koneksi WA putus (code ${code}), menyambung ulang...`)
      connect(onMessage)
    }
  })

  thisSock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (sock !== thisSock) return // socket ini sudah digantikan → jangan proses ganda
    for (const m of messages) {
      const k = m.key as (proto.IMessageKey & { remoteJidAlt?: string; addressingMode?: string }) | undefined
      log.info(
        `[upsert type=${type}] jid=${k?.remoteJid} alt=${k?.remoteJidAlt ?? '-'} mode=${k?.addressingMode ?? '-'} fromMe=${k?.fromMe} isi=${m.message ? Object.keys(m.message).join(',') : 'null'}`,
      )
    }
    if (type !== 'notify') return
    for (const m of messages) {
      if (m.key?.fromMe) continue
      const im = baileysToIncoming(m)
      if (!im || !m.key) {
        log.info(`  → diabaikan (bukan DM teks/foto yang didukung): jid=${m.key?.remoteJid}`)
        continue
      }
      log.info(`  → diproses: dari=${im.from} kind=${im.kind} teks="${im.text.slice(0, 40)}"`)
      remember(im.id, { key: m.key, jid: m.key.remoteJid as string, raw: m })
      rememberReplyJid(im.from, m.key.remoteJid as string)
      try {
        await onMessage(im)
      } catch (e) {
        log.error('Error proses pesan masuk', e)
      }
    }
  })
}

/** Unduh media (foto) dari pesan yang tersimpan di cache → base64. */
export async function downloadRecentMedia(id: string): Promise<{ base64: string; mimeType: string }> {
  const ctx = getRecent(id)
  if (!ctx) throw new Error(`Pesan ${id} tidak ada di cache, tak bisa unduh media`)
  const buf = (await downloadMediaMessage(ctx.raw as Parameters<typeof downloadMediaMessage>[0], 'buffer', {}, {
    logger: silent,
    reuploadRequest: getSock().updateMediaMessage,
  })) as Buffer
  const mimeType = ctx.raw.message?.imageMessage?.mimetype ?? 'image/jpeg'
  return { base64: buf.toString('base64'), mimeType }
}
