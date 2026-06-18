/**
 * agents/admin-agent/index.ts
 * Admin Agent (bendahara): verifikasi bukti transfer & catat pelunasan.
 *
 * Alur (Skenario 1 blueprint):
 *   1. Kenali penghuni dari nomor WA (identitas paling andal).
 *   2. Baca foto bukti transfer via Claude Vision (transfer-verifier).
 *   3. Cocokkan nominal + nama dengan tagihan penghuni yang belum lunas.
 *   4. Kalau yakin → tandai lunas otomatis + balas ramah.
 *      Kalau ragu → JANGAN ubah data, eskalasi ke manager untuk konfirmasi.
 */
import { createLogger } from '../../core/logger.js'
import { sendText, notifyManager } from '../../core/messenger.js'
import { writeLog } from '../../core/firebase.js'
import { emitActivity, maskPhone } from '../../core/activity.js'
import { today, rupiah } from '../../core/date.js'
import {
  findPenghuniByPhone,
  getAllTagihan,
  tagihanBelumOf,
  bayarTagihan,
} from '../../core/db.js'
import type { Penghuni, Tagihan } from '../../core/types.js'
import { extractTransferData, type TransferData } from './transfer-verifier.js'

const log = createLogger('Admin-Agent')

/** sisa tagihan yang masih harus dibayar. */
function sisaTagihan(t: Tagihan): number {
  return t.jumlah - (Number(t.jumlah_bayar) || 0)
}

interface MatchResult {
  decision: 'auto_lunas' | 'auto_partial' | 'ambiguous' | 'not_bukti' | 'no_match'
  tagihan?: Tagihan
  reason: string
}

/**
 * Logika pencocokan: cocokkan nominal transfer dengan sisa tagihan penghuni.
 * Auto-lunas hanya jika ADA tepat satu tagihan yang nominalnya pas → aman.
 */
export function matchTransfer(data: TransferData, tagihanBelum: Tagihan[]): MatchResult {
  if (!data.is_bukti_transfer) {
    return { decision: 'not_bukti', reason: 'Gambar bukan bukti transfer' }
  }
  if (data.nominal == null) {
    return { decision: 'ambiguous', reason: 'Nominal tidak terbaca dari struk' }
  }
  if (tagihanBelum.length === 0) {
    return { decision: 'no_match', reason: 'Tidak ada tagihan belum lunas' }
  }
  const nominal = data.nominal
  const exact = tagihanBelum.filter((t) => sisaTagihan(t) === nominal)
  if (exact.length === 1) {
    return { decision: 'auto_lunas', tagihan: exact[0], reason: 'Nominal cocok persis dengan sisa 1 tagihan' }
  }
  if (exact.length > 1) {
    return { decision: 'ambiguous', reason: 'Nominal cocok dengan >1 tagihan, perlu konfirmasi' }
  }
  const sebagian = tagihanBelum.filter((t) => nominal > 0 && nominal < sisaTagihan(t))
  if (sebagian.length === 1) {
    return { decision: 'auto_partial', tagihan: sebagian[0], reason: 'Nominal lebih kecil dari sisa 1 tagihan (bayar sebagian)' }
  }
  if (sebagian.length > 1) {
    return { decision: 'ambiguous', reason: 'Pembayaran sebagian cocok ke >1 tagihan, perlu konfirmasi' }
  }
  return { decision: 'ambiguous', reason: 'Nominal tidak cocok dengan tagihan manapun (mis. lebih bayar)' }
}

/**
 * Heuristik idempotensi: bukti yang sama kemungkinan sudah dicatat hari ini.
 * Cek status tagihan saja (sesuai keputusan desain): tagihan sudah punya
 * pembayaran di tanggal yang sama dan minimal sebesar nominal ini.
 */
export function mungkinDuplikat(t: Tagihan, nominal: number, tgl: string): boolean {
  if (!t.tgl) return false // tagihan belum pernah dibayar → pasti bukan duplikat
  return t.tgl === tgl && (Number(t.jumlah_bayar) || 0) >= nominal
}

/** Ringkasan untuk notifikasi manager. */
function ringkasBukti(data: TransferData, penghuni: Penghuni | null, phone: string): string {
  return [
    `Pengirim: ${data.nama_pengirim ?? '-'}`,
    `Nominal: ${data.nominal != null ? rupiah(data.nominal) : '-'}`,
    `Bank: ${data.bank_tujuan ?? '-'}`,
    `Tanggal: ${data.tanggal ?? '-'}`,
    `Dari WA: ${phone}${penghuni ? ` (${penghuni.nama}, kamar ${penghuni.kamar})` : ' (tidak dikenali)'}`,
  ].join('\n')
}

/**
 * Proses satu foto bukti transfer. Mengirim balasan ke penghuni & (bila perlu)
 * notifikasi ke manager. Tidak melempar error ke pemanggil — selalu best-effort.
 */
export async function handleTransferProof(opts: {
  phone: string
  imageBase64: string
  mediaType?: 'image/jpeg' | 'image/png' | 'image/webp'
}): Promise<void> {
  const { phone } = opts
  let penghuni: Penghuni | null = null
  try {
    penghuni = await findPenghuniByPhone(phone).catch(() => null)

    emitActivity('admin', `Memeriksa bukti transfer dari ${maskPhone(phone)}`, {
      detail: penghuni ? `${penghuni.nama}, kamar ${penghuni.kamar}` : 'penghuni belum dikenali',
    })
    const data = await extractTransferData(opts.imageBase64, opts.mediaType)

    // Kandidat tagihan: kalau penghuni dikenali, pakai tagihannya;
    // kalau nama pengirim cocok ke penghuni lain, itu urusan manager (eskalasi).
    let tagihanBelum: Tagihan[] = []
    if (penghuni) {
      const all = await getAllTagihan()
      tagihanBelum = tagihanBelumOf(all, penghuni.nama)
    }

    const m = matchTransfer(data, tagihanBelum)
    log.info(`Keputusan match: ${m.decision} — ${m.reason}`)

    // Auto-catat: lunas penuh ATAU sebagian. Keduanya kumulatif & idempoten.
    if ((m.decision === 'auto_lunas' || m.decision === 'auto_partial') && m.tagihan && penghuni) {
      if (mungkinDuplikat(m.tagihan, data.nominal!, today())) {
        log.info(`Bukti duplikat untuk tagihan ${m.tagihan.id} — dilewati`)
        emitActivity('admin', 'Bukti transfer duplikat (sudah tercatat hari ini)', { level: 'info' })
        await sendText(
          phone,
          `Sip kak ${penghuni.nama}, pembayaran ini sudah tercatat di kami hari ini ya 🙏 Makasih!`,
        )
        return
      }

      const totalBayar = (Number(m.tagihan.jumlah_bayar) || 0) + data.nominal!
      const status = await bayarTagihan(m.tagihan.id, totalBayar, m.tagihan.jumlah, today())
      const sisaBaru = Math.max(0, m.tagihan.jumlah - totalBayar)

      await writeLog(
        `Pembayaran ${rupiah(data.nominal!)} dari ${penghuni.nama} (kamar ${penghuni.kamar}) ` +
          `untuk ${m.tagihan.bulan} — ${status} [via Admin AI]`,
        status === 'lunas' ? 'green' : 'amber',
        m.tagihan.property_id,
      )

      if (status === 'lunas') {
        await sendText(
          phone,
          `Oke kak ${penghuni.nama}, pembayaran kos bulan ${m.tagihan.bulan} ` +
            `sebesar ${rupiah(data.nominal!)} sudah kami terima dan tercatat LUNAS ya. Makasih banyak! 🙏`,
        )
      } else {
        await sendText(
          phone,
          `Oke kak ${penghuni.nama}, diterima pembayaran ${rupiah(data.nominal!)} untuk bulan ${m.tagihan.bulan} ya. ` +
            `Tercatat SEBAGIAN, sisanya ${rupiah(sisaBaru)}. Makasih 🙏`,
        )
        await notifyManager(
          `🟡 Pembayaran SEBAGIAN tercatat otomatis.\n` +
            `${penghuni.nama} (kamar ${penghuni.kamar}) — ${m.tagihan.bulan}\n` +
            `Dibayar: ${rupiah(data.nominal!)}, sisa: ${rupiah(sisaBaru)}`,
        ).catch(() => {})
      }

      emitActivity('admin', `Pembayaran ${penghuni.nama} tercatat ${status}`, {
        detail: `${m.tagihan.bulan} — ${rupiah(data.nominal!)}${status === 'kurang' ? `, sisa ${rupiah(sisaBaru)}` : ''}`,
        level: 'success',
      })
      log.info(`Tagihan ${m.tagihan.id} ditandai ${status}`)
      return
    }

    if (m.decision === 'not_bukti') {
      emitActivity('admin', 'Foto bukan bukti transfer', { level: 'warn' })
      await sendText(
        phone,
        'Hmm kak, sepertinya foto ini bukan bukti transfer ya. Boleh dikirim ulang ' +
          'screenshot/struk transfernya? Makasih kak 🙏',
      )
      return
    }

    // Selain itu: ragu → balas sopan + eskalasi ke manager, JANGAN ubah data.
    await sendText(
      phone,
      'Oke kak, bukti transfernya sudah kami terima ya. Lagi kami cek dulu sama catatan ' +
        'tagihan, nanti kami kabari lagi. Makasih ya 🙏',
    )
    emitActivity('admin', 'Perlu cek manual → eskalasi ke manager', {
      detail: m.reason,
      level: 'warn',
    })
    await notifyManager(
      `🧾 Perlu cek manual — bukti transfer belum bisa auto-verifikasi.\n` +
        `Alasan: ${m.reason}\n${ringkasBukti(data, penghuni, phone)}`,
    )
  } catch (e) {
    log.error('Gagal proses bukti transfer', e)
    await sendText(
      opts.phone,
      'Oke kak, buktinya sudah kami terima. Maaf lagi ada kendala di sistem pembacaan, ' +
        'nanti kami cek manual ya 🙏',
    ).catch(() => {})
    await notifyManager(
      `⚠️ Admin AI gagal membaca bukti transfer dari ${opts.phone}` +
        `${penghuni ? ` (${penghuni.nama})` : ''}. Tolong cek manual.`,
    ).catch(() => {})
  }
}
