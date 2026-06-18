/**
 * Sumber fakta kos (wifi, jam, aturan, rekening, alamat, fasilitas, FAQ) dari
 * config/kos-info.json. Disuntik ke system prompt resepsionis agar jawabannya
 * akurat (tidak mengarang). File AI-owned (bukan schema web app).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { z } from 'zod'
import { createLogger } from './logger.js'

const log = createLogger('KosInfo')

export const KosInfoSchema = z
  .object({
    wifi: z.object({ ssid: z.string(), password: z.string() }).partial().optional(),
    jam: z.record(z.string()).optional(),
    rekening: z
      .array(z.object({ bank: z.string(), nomor: z.string(), atas_nama: z.string() }).partial())
      .optional(),
    alamat: z.string().optional(),
    fasilitas: z.array(z.string()).optional(),
    aturan: z.array(z.string()).optional(),
    faq: z.array(z.object({ q: z.string(), a: z.string() })).optional(),
    catatan: z.string().optional(),
  })
  .passthrough()
export type KosInfo = z.infer<typeof KosInfoSchema>

let cache: KosInfo | null = null

export function loadKosInfo(): KosInfo {
  if (cache) return cache
  try {
    const raw = readFileSync(resolve(process.cwd(), 'config/kos-info.json'), 'utf8')
    const parsed = KosInfoSchema.safeParse(JSON.parse(raw))
    if (!parsed.success) {
      log.warn('kos-info.json tidak sesuai skema, pakai kosong')
      cache = {}
    } else {
      cache = parsed.data
    }
  } catch (e) {
    log.warn('kos-info.json tidak terbaca, pakai kosong', e instanceof Error ? e.message : e)
    cache = {}
  }
  return cache
}

export function _clearKosInfoCache(): void {
  cache = null
}

/** Render fakta kos jadi blok teks ringkas untuk system prompt. */
export function kosInfoToPrompt(info: KosInfo): string {
  const lines: string[] = []
  if (info.alamat) lines.push(`Alamat: ${info.alamat}`)
  if (info.wifi?.ssid || info.wifi?.password)
    lines.push(`Wifi: SSID ${info.wifi?.ssid ?? '-'}, password ${info.wifi?.password ?? '-'}`)
  if (info.jam && Object.keys(info.jam).length)
    lines.push('Jam: ' + Object.entries(info.jam).map(([k, v]) => `${k} ${v}`).join(', '))
  if (info.rekening?.length)
    lines.push(
      'Rekening: ' + info.rekening.map((r) => `${r.bank ?? ''} ${r.nomor ?? ''} a.n. ${r.atas_nama ?? ''}`.trim()).join('; '),
    )
  if (info.fasilitas?.length) lines.push('Fasilitas: ' + info.fasilitas.join(', '))
  if (info.aturan?.length) lines.push('Aturan: ' + info.aturan.join('; '))
  if (info.faq?.length) lines.push('FAQ:\n' + info.faq.map((f) => `- ${f.q} → ${f.a}`).join('\n'))
  if (info.catatan) lines.push(`Catatan: ${info.catatan}`)
  return lines.length ? lines.join('\n') : '(info kos belum diisi)'
}
