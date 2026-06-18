/**
 * agents/followup-agent/reminder.ts
 * Logika murni untuk pengingat tindak-lanjut keluhan (tanpa I/O, mudah dites).
 */
import type { Maintenance } from '../../core/types.js'

const PRIORITAS_ORDER: Record<Maintenance['prioritas'], number> = { high: 0, medium: 1, low: 2 }
const IKON: Record<Maintenance['prioritas'], string> = { high: '🔴', medium: '🟠', low: '🟡' }

/** Selisih hari dari tgl (YYYY-MM-DD) ke acuan (default hari ini), minimal 0. */
export function umurHari(tgl: string, acuan = new Date()): number {
  const start = new Date(tgl + 'T00:00:00Z')
  const end = new Date(acuan.toISOString().split('T')[0] + 'T00:00:00Z')
  const hari = Math.round((end.getTime() - start.getTime()) / 86_400_000)
  return Math.max(0, hari)
}

/** Keluhan belum selesai (open/in_progress), urut prioritas lalu tertua dulu. */
export function keluhanBelumSelesai(items: Maintenance[]): Maintenance[] {
  return items
    .filter((m) => m.status === 'open' || m.status === 'in_progress')
    .sort((a, b) => {
      const p = PRIORITAS_ORDER[a.prioritas] - PRIORITAS_ORDER[b.prioritas]
      return p !== 0 ? p : a.tgl.localeCompare(b.tgl)
    })
}

export interface ReminderDigest {
  /** Daftar terurut deterministik; nomor tampilan = index + 1 (dipakai juga untuk ACC). */
  urutan: Maintenance[]
  /** Teks siap kirim WA, atau null kalau tidak ada keluhan terbuka. */
  teks: string | null
}

export function buildReminderDigest(items: Maintenance[], acuan = new Date()): ReminderDigest {
  const urutan = keluhanBelumSelesai(items)
  if (urutan.length === 0) return { urutan, teks: null }
  const baris = urutan.map(
    (m, i) => `${i + 1}. ${IKON[m.prioritas]} Kamar ${m.kamar} — ${m.deskripsi} (${umurHari(m.tgl, acuan)} hari, ${m.status})`,
  )
  const teks = [
    `🛠️ *Keluhan belum selesai* (${urutan.length})`,
    ``,
    ...baris,
    ``,
    `Kalau sudah beres, balas "selesai <no>" ya (mis. "selesai 1").`,
  ].join('\n')
  return { urutan, teks }
}
