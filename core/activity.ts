/**
 * core/activity.ts
 * "Bus aktivitas" in-process untuk dashboard live. Tiap agent memancarkan event
 * kecil (pesan masuk, verifikasi, dll). Dashboard berlangganan via SSE.
 *
 * Sengaja ringan & tanpa dependency: hanya EventEmitter + ring buffer in-memory.
 */
import { EventEmitter } from 'node:events'

export type AgentName = 'whatsapp' | 'admin' | 'maintenance' | 'followup' | 'system'
export type ActivityLevel = 'info' | 'success' | 'warn' | 'error'

export interface ActivityEvent {
  id: number
  ts: string
  agent: AgentName
  action: string
  detail?: string
  level: ActivityLevel
}

const bus = new EventEmitter()
bus.setMaxListeners(50)

const MAX_BUFFER = 100
const recent: ActivityEvent[] = []
let seq = 0

/** Pancarkan satu event aktivitas. Dipanggil agent di titik-titik penting. */
export function emitActivity(
  agent: AgentName,
  action: string,
  opts: { detail?: string; level?: ActivityLevel } = {},
): void {
  const ev: ActivityEvent = {
    id: ++seq,
    ts: new Date().toISOString(),
    agent,
    action,
    detail: opts.detail,
    level: opts.level ?? 'info',
  }
  recent.push(ev)
  if (recent.length > MAX_BUFFER) recent.shift()
  bus.emit('activity', ev)
}

/** Berlangganan event baru. Mengembalikan fungsi untuk berhenti berlangganan. */
export function onActivity(cb: (ev: ActivityEvent) => void): () => void {
  bus.on('activity', cb)
  return () => bus.off('activity', cb)
}

/** Snapshot event terakhir (untuk replay saat dashboard baru connect). */
export function getRecentActivity(): ActivityEvent[] {
  return [...recent]
}

/** Samarkan nomor untuk tampilan dashboard, mis. "628123456789" → "…6789". */
export function maskPhone(phone: string): string {
  const d = (phone ?? '').replace(/\D/g, '')
  return d.length >= 4 ? '…' + d.slice(-4) : (phone || '?')
}
