/**
 * agents/admin-agent/transfer-verifier.ts
 * Baca foto bukti transfer pakai Claude Vision → data terstruktur (Zod-validated).
 * Tidak perlu library OCR tambahan.
 */
import { z } from 'zod'
import { vision } from '../../core/llm-client.js'
import { createLogger } from '../../core/logger.js'
import { stripFence } from '../../core/llm-json.js'

const log = createLogger('TransferVerifier')

export const TransferDataSchema = z.object({
  /** true kalau gambar memang bukti transfer/pembayaran. */
  is_bukti_transfer: z.boolean(),
  /** Nominal transfer dalam angka rupiah, null kalau tidak terbaca. */
  nominal: z.number().nullable(),
  /** Nama pengirim, null kalau tidak terbaca. */
  nama_pengirim: z.string().nullable(),
  /** Bank/e-wallet tujuan, null kalau tidak terbaca. */
  bank_tujuan: z.string().nullable(),
  /** Tanggal transfer (apa adanya dari struk), null kalau tidak terbaca. */
  tanggal: z.string().nullable(),
  /** Status keberhasilan di struk (mis. "Berhasil"), null kalau tidak ada. */
  status_transaksi: z.string().nullable(),
  /** Catatan ekstra dari Claude (mis. struk buram), boleh kosong. */
  catatan: z.string().nullable().optional(),
})

export type TransferData = z.infer<typeof TransferDataSchema>

const SYSTEM = [
  'Kamu adalah pemeriksa bukti transfer untuk admin kos.',
  'Tugasmu HANYA mengekstrak data dari gambar yang dikirim, apa adanya.',
  'Jangan mengarang angka. Kalau sebuah field tidak terbaca jelas, isi null.',
  'Balas HANYA dengan JSON valid sesuai skema, tanpa teks lain, tanpa markdown fence.',
].join(' ')

const PROMPT = [
  'Ini foto bukti transfer/pembayaran. Ekstrak ke JSON dengan field persis berikut:',
  '{',
  '  "is_bukti_transfer": boolean,   // apakah ini benar bukti transfer?',
  '  "nominal": number|null,          // angka saja, tanpa "Rp" atau titik. contoh: 750000',
  '  "nama_pengirim": string|null,',
  '  "bank_tujuan": string|null,      // bank/e-wallet tujuan',
  '  "tanggal": string|null,          // tanggal transaksi apa adanya',
  '  "status_transaksi": string|null, // mis. "Berhasil"/"Sukses"',
  '  "catatan": string|null           // mis. "struk buram" kalau ada masalah baca',
  '}',
  'Balas JSON saja.',
].join('\n')

/**
 * Ekstrak data transfer dari gambar base64. Lempar error kalau JSON tidak valid
 * (pemanggil yang memutuskan fallback ke verifikasi manual manager).
 */
export async function extractTransferData(
  imageBase64: string,
  mediaType: 'image/jpeg' | 'image/png' | 'image/webp' = 'image/jpeg',
): Promise<TransferData> {
  const raw = await vision({ system: SYSTEM, prompt: PROMPT, imageBase64, mediaType })
  let parsed: unknown
  try {
    parsed = JSON.parse(stripFence(raw))
  } catch {
    log.error('Output Vision bukan JSON valid', raw)
    throw new Error('Gagal parse hasil pembacaan bukti transfer')
  }
  const result = TransferDataSchema.safeParse(parsed)
  if (!result.success) {
    log.error('JSON tidak sesuai skema', result.error.flatten())
    throw new Error('Data bukti transfer tidak lengkap/format salah')
  }
  log.info('Bukti transfer terbaca', result.data)
  return result.data
}
