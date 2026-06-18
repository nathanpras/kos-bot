/**
 * agents/whatsapp-agent/router.ts
 * Klasifikasi niat pesan penghuni. fast-path kata kunci (murah, untuk kasus jelas)
 * + LLM (JSON+Zod) untuk yang ambigu. Fallback ke heuristik bila LLM gagal.
 */
import { z } from 'zod'
import { chat } from '../../core/llm-client.js'
import { createLogger } from '../../core/logger.js'
import { stripFence } from '../../core/llm-json.js'

const log = createLogger('WA-Router')

export type Intent =
  | 'bukti_transfer'
  | 'tanya_tagihan'
  | 'mau_bayar'
  | 'keluhan'
  | 'tanya_umum'
  | 'basa_basi'
  | 'lainnya'

const TRANSFER_WORDS = ['transfer', 'tf', 'bayar', 'pembayaran', 'lunas', 'bukti', 'sudah kirim', 'udah kirim', 'struk']
const MAINTENANCE_WORDS = [
  'ac', 'rusak', 'bocor', 'mati', 'lampu', 'kunci', 'seret', 'macet', 'air', 'wastafel', 'kran', 'keran',
  'toilet', 'wc', 'kloset', 'kamar mandi', 'listrik', 'konslet', 'galon', 'pintu', 'jendela', 'komplain',
  'keluhan', 'tidak dingin', 'kurang dingin', 'gak dingin', 'ga dingin',
]

function contains(text: string, words: string[]): boolean {
  const t = text.toLowerCase()
  return words.some((w) => t.includes(w))
}

export interface RouteInput {
  text: string
  hasImage: boolean
}

/** Fast-path tanpa LLM. Return Intent untuk kasus jelas, atau null kalau perlu LLM. */
export function fastIntent({ text, hasImage }: RouteInput): Intent | null {
  if (hasImage && (contains(text, TRANSFER_WORDS) || text.trim() === '')) return 'bukti_transfer'
  if (hasImage && !contains(text, MAINTENANCE_WORDS)) return 'bukti_transfer'
  if (contains(text, MAINTENANCE_WORDS)) return 'keluhan'
  return null
}

const IntentSchema = z.object({
  intent: z.enum(['bukti_transfer', 'tanya_tagihan', 'mau_bayar', 'keluhan', 'tanya_umum', 'basa_basi', 'lainnya']),
})

const CLASSIFY_SYSTEM = [
  'Klasifikasikan niat pesan penghuni kos ke SATU label.',
  'Balas HANYA JSON: {"intent": "..."} tanpa teks lain.',
  'Label: bukti_transfer (mengaku sudah bayar/ada bukti), mau_bayar (mau/berniat bayar, belum ada bukti),',
  'tanya_tagihan (menanyakan jumlah/status tagihannya), keluhan (kerusakan/maintenance),',
  'tanya_umum (info kos: wifi, jam, aturan, alamat, fasilitas), basa_basi (sapaan/obrolan ringan),',
  'lainnya (di luar itu).',
].join(' ')

/** Klasifikasi akhir: fast-path dulu, LLM untuk ambigu, fallback heuristik. */
export async function classifyIntent(input: RouteInput): Promise<Intent> {
  const fast = fastIntent(input)
  if (fast) return fast
  if (!input.text.trim()) return 'lainnya'
  try {
    const raw = await chat({
      system: CLASSIFY_SYSTEM,
      messages: [{ role: 'user', content: input.text }],
      maxTokens: 40,
    })
    const parsed = IntentSchema.safeParse(JSON.parse(stripFence(raw)))
    if (parsed.success) return parsed.data.intent
    log.warn('Hasil klasifikasi tak sesuai skema, pakai fallback')
  } catch (e) {
    log.warn('Klasifikasi LLM gagal, pakai fallback', e instanceof Error ? e.message : e)
  }
  if (contains(input.text, TRANSFER_WORDS)) return 'mau_bayar'
  return 'tanya_umum'
}
