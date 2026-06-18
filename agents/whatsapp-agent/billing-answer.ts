/**
 * Jawab pertanyaan "tagihan saya berapa?" dari data Firestore (angka nyata),
 * lalu diperhalus jadi balasan ramah lewat Claude.
 */
import { getAllTagihan, tagihanBelumOf } from '../../core/db.js'
import { chat } from '../../core/llm-client.js'
import { rupiah } from '../../core/date.js'
import { createLogger } from '../../core/logger.js'
import type { Penghuni, Tagihan } from '../../core/types.js'

const log = createLogger('WA-Billing')

function sisa(t: Tagihan): number {
  return (t.jumlah ?? 0) - (t.jumlah_bayar ?? 0)
}

export async function answerTagihan(penghuni: Penghuni | null): Promise<string> {
  if (!penghuni) {
    return 'Boleh sebut nama & nomor kamarnya kak? Biar saya cek tagihannya ya 🙏'
  }
  let belum: Tagihan[] = []
  try {
    const all = await getAllTagihan()
    belum = tagihanBelumOf(all, penghuni.nama)
  } catch (e) {
    log.warn('Gagal baca tagihan', e instanceof Error ? e.message : e)
    return `Sebentar ya kak ${penghuni.nama}, saya cek dulu tagihannya ke pengelola 🙏`
  }
  if (belum.length === 0) {
    return `Tagihan kak ${penghuni.nama} sudah lunas semua kok 🙏 Makasih ya!`
  }
  const detail = belum.map((t) => `${t.bulan}: ${rupiah(sisa(t))} (${t.status})`).join(', ')
  const system =
    'Kamu resepsionis kos yang ramah. Sampaikan status tagihan penghuni dengan singkat, ' +
    'hangat, Bahasa Indonesia santai. Jangan mengubah angka. Maksimal 2 kalimat.'
  const user = `Penghuni: ${penghuni.nama}, kamar ${penghuni.kamar}. Tagihan belum lunas: ${detail}. Sampaikan ke dia.`
  try {
    return await chat({ system, messages: [{ role: 'user', content: user }], maxTokens: 200 })
  } catch {
    return `Halo kak ${penghuni.nama}, tagihan yang belum lunas: ${detail}. Kalau sudah bayar, kirim bukti transfernya ya 🙏`
  }
}
