/**
 * agents/maintenance-agent/complaint-handler.ts
 * Kategorisasi keluhan dari teks WA: ringan vs berat → prioritas + ringkasan masalah.
 *
 * Pakai Claude untuk klasifikasi (lebih luwes dari kata kunci), dengan fallback
 * heuristik kalau API tidak tersedia / gagal parse — supaya tetap jalan di mode dev.
 */
import { z } from 'zod'
import { chat } from '../../core/llm-client.js'
import { createLogger } from '../../core/logger.js'
import { stripFence } from '../../core/llm-json.js'

const log = createLogger('ComplaintHandler')

export const ComplaintSchema = z.object({
  /** Ringkasan singkat masalah, mis. "AC tidak dingin". */
  masalah: z.string(),
  /** ringan = bisa nunggu (lampu, kunci seret); berat = mendesak (AC mati, bocor, listrik). */
  kategori: z.enum(['ringan', 'berat']),
  /** Nomor kamar kalau disebut di teks, null kalau tidak. */
  kamar: z.string().nullable(),
})
export type Complaint = z.infer<typeof ComplaintSchema>

/**
 * Map kategori → prioritas Maintenance. AI hanya menghasilkan 'low'/'high'
 * (web app boleh memakai 'medium'); 'berat' = high, 'ringan' = low.
 */
export function prioritasOf(kategori: 'ringan' | 'berat'): 'low' | 'high' {
  return kategori === 'berat' ? 'high' : 'low'
}

const SYSTEM =
  'Kamu pembantu teknisi kos. Klasifikasikan keluhan penghuni. ' +
  'Balas HANYA JSON valid tanpa markdown: ' +
  '{"masalah": string, "kategori": "ringan"|"berat", "kamar": string|null}. ' +
  'berat = mendesak (AC mati/tidak dingin, kebocoran air, listrik konslet, pintu rusak tak bisa dikunci). ' +
  'ringan = bisa menunggu (lampu mati, kunci seret, kran menetes kecil).'

const BERAT_WORDS = [
  'ac', 'bocor', 'kebocoran', 'konslet', 'korslet', 'listrik mati', 'mati total',
  'banjir', 'tidak bisa dikunci', 'gak bisa dikunci', 'air mati', 'tidak dingin', 'kurang dingin',
]

/** Ekstrak nomor kamar dari teks bebas, mis. "kamar 3" / "kmr 12". */
export function detectKamar(text: string): string | null {
  const m = text.match(/\b(?:kamar|kmr|no\.?)\s*([0-9]{1,3}[a-zA-Z]?)\b/i)
  return m ? m[1] : null
}

/** Fallback tanpa LLM: heuristik kata kunci. */
export function heuristicClassify(text: string): Complaint {
  const t = text.toLowerCase()
  const berat = BERAT_WORDS.some((w) => t.includes(w))
  return {
    masalah: text.trim().slice(0, 120) || 'Keluhan tanpa detail',
    kategori: berat ? 'berat' : 'ringan',
    kamar: detectKamar(text),
  }
}

/** Klasifikasi keluhan. Tidak pernah melempar — selalu balikkan sesuatu yang masuk akal. */
export async function classifyComplaint(text: string): Promise<Complaint> {
  try {
    const raw = await chat({
      system: SYSTEM,
      messages: [{ role: 'user', content: text || '(pesan kosong)' }],
      maxTokens: 256,
    })
    const parsed = ComplaintSchema.safeParse(JSON.parse(stripFence(raw)))
    if (parsed.success) {
      // Lengkapi kamar dari teks kalau model tidak menemukannya.
      if (!parsed.data.kamar) parsed.data.kamar = detectKamar(text)
      return parsed.data
    }
    log.warn('Hasil klasifikasi tidak sesuai skema, pakai heuristik')
  } catch (e) {
    log.warn('Klasifikasi LLM gagal, pakai heuristik', e instanceof Error ? e.message : e)
  }
  return heuristicClassify(text)
}
