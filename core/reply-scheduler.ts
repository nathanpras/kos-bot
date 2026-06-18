/**
 * Menjadwalkan balasan ke penghuni dengan jeda manusiawi (anti-ban). "Mengetik" muncul
 * di ~6 dtk terakhir. Bubble baru saat menunggu → cancelReply lalu evaluasi ulang.
 * Saat delaysDisabled (DRY_RUN/test cepat) → kirim langsung tanpa jeda.
 */
import { config, delaysDisabled } from './config.js'
import { sendText, sendTyping } from './messenger.js'
import { createLogger } from './logger.js'

const log = createLogger('ReplyScheduler')

interface Pending {
  cancelled: boolean
  timer: ReturnType<typeof setTimeout>
  typing?: ReturnType<typeof setTimeout>
}
const pending = new Map<string, Pending>()

function randBetween(min: number, max: number): number {
  return Math.floor(min + Math.random() * Math.max(0, max - min))
}

export function cancelReply(to: string): boolean {
  const p = pending.get(to)
  if (!p) return false
  p.cancelled = true
  clearTimeout(p.timer)
  if (p.typing) clearTimeout(p.typing)
  pending.delete(to)
  return true
}

/** Batalkan SEMUA balasan tertunda (mis. saat koneksi WA putus) agar tak ada balasan hantu. */
export function cancelAllReplies(): void {
  for (const to of [...pending.keys()]) cancelReply(to)
}

export function scheduleReply(to: string, text: string): void {
  cancelReply(to)
  if (delaysDisabled()) {
    void sendText(to, text)
    return
  }
  const delay = randBetween(config.intake.replyDelayMinMs, config.intake.replyDelayMaxMs)
  const entry: Pending = { cancelled: false, timer: setTimeout(() => {}, 0) }
  clearTimeout(entry.timer)
  entry.timer = setTimeout(async () => {
    pending.delete(to)
    if (entry.cancelled) return
    try {
      await sendText(to, text)
    } catch (e) {
      log.warn(`Gagal kirim balasan terjadwal → ${to}`, e)
    }
  }, delay)
  const lead = Math.min(6000, delay)
  entry.typing = setTimeout(() => {
    if (!entry.cancelled) void sendTyping(to)
  }, delay - lead)
  pending.set(to, entry)
}
