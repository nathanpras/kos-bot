/**
 * Orkestrator intake hybrid. Per percakapan: kenali identitas/kamar, lalu satu panggilan LLM
 * "resepsionis" memutuskan cukup/belum + menyusun balasan ringkas + kesimpulan terstruktur.
 * Rem: maksimum config.intake.maxProbes pertanyaan; mentok → simpulkan apa adanya.
 * Efek samping (catat + notif owner) hanya saat kesimpulan jelas.
 */
import { z } from 'zod'
import { config } from '../../core/config.js'
import { createLogger } from '../../core/logger.js'
import { chat } from '../../core/llm-client.js'
import { stripFence } from '../../core/llm-json.js'
import { contactName, parseKamar } from '../../core/contacts.js'
import { findPenghuniByPhone } from '../../core/db.js'
import { getMemory, appendTurn } from '../../core/memory.js'
import { emitActivity, maskPhone } from '../../core/activity.js'
import { scheduleReply } from '../../core/reply-scheduler.js'
import { notifyManager } from '../../core/messenger.js'
import { classifyIntent, type Intent } from './router.js'
import { handleComplaint } from '../maintenance-agent/index.js'
import { answerTagihan } from './billing-answer.js'
import { loadKosInfo, kosInfoToPrompt } from '../../core/kos-info.js'
import type { Penghuni } from '../../core/types.js'

const log = createLogger('Intake')

export interface Identity {
  kamar: string | null
  nama: string | null
  penghuni: Penghuni | null
}

export async function resolveIdentity(from: string): Promise<Identity> {
  const nama = contactName(from) ?? null
  let kamar = parseKamar(nama ?? undefined)
  const penghuni = await findPenghuniByPhone(from).catch(() => null)
  if (!kamar && penghuni?.kamar) kamar = penghuni.kamar
  return { kamar, nama: nama ?? penghuni?.nama ?? null, penghuni }
}

export const IntakeSchema = z.object({
  /** Apakah pesan berhubungan dengan kos ini. Default true bila model tak menyebut (jangan ghosting). */
  relevan_kos: z.boolean().default(true),
  cukup: z.boolean(),
  balasan_penghuni: z.string(),
  butuh_owner: z.boolean(),
  kesimpulan: z
    .object({
      tipe: z.enum(['keluhan', 'tagihan', 'bayar', 'umum', 'lainnya']),
      kamar: z.string().nullable(),
      ringkasan: z.string(),
      kategori: z.enum(['ringan', 'berat']).nullable(),
    })
    .nullable(),
})
export type IntakeDecision = z.infer<typeof IntakeSchema>

function systemPrompt(identity: Identity, intent: Intent, forceConclude: boolean): string {
  const kosInfo = kosInfoToPrompt(loadKosInfo())
  const tahuKamar = identity.kamar ? `Kamar penghuni: ${identity.kamar}.` : 'Kamar penghuni BELUM diketahui.'
  return [
    'Kamu resepsionis kos yang ramah TAPI tidak lebay (emoji seperlunya, tanpa drama berlebihan).',
    'KAMU HANYA melayani urusan kos ini. Kalau pesan TIDAK berhubungan dengan kos (mis. salah sambung,',
    'jualan/promosi, obrolan pribadi, urusan di luar kos), set "relevan_kos"=false, kosongkan "kesimpulan"',
    'dan "balasan_penghuni" (string kosong). JANGAN menjawab/menanggapi hal di luar urusan kos.',
    'Tugas: pahami maksud penghuni dari SELURUH pesan, ngulik SECUKUPNYA (jangan bertele-tele),',
    'sampai masalah/permintaan jelas. Kalau info penting kurang, ajukan SATU pertanyaan paling penting.',
    'Kalau kamar belum diketahui dan tak bisa disimpulkan, tanyakan kamarnya lebih dulu.',
    forceConclude ? 'PENTING: jangan bertanya lagi; simpulkan dari info yang ada sekarang (cukup=true).' : '',
    tahuKamar,
    `Dugaan tipe kebutuhan: ${intent}.`,
    'Info kos (untuk menjawab pertanyaan umum):', kosInfo,
    'Balas HANYA JSON valid tanpa markdown dengan bentuk:',
    '{"relevan_kos": boolean, "cukup": boolean, "balasan_penghuni": string, "butuh_owner": boolean,',
    ' "kesimpulan": {"tipe":"keluhan|tagihan|bayar|umum|lainnya","kamar":string|null,"ringkasan":string,"kategori":"ringan|berat|null"} | null}',
    'balasan_penghuni = pesan yang dikirim ke penghuni sekarang (pertanyaan kalau cukup=false, atau penutup singkat kalau cukup=true).',
    'kategori hanya untuk tipe keluhan (berat=mendesak: AC mati/tidak dingin, bocor, listrik, pintu tak terkunci).',
    'butuh_owner=true kalau perlu tindakan/keputusan owner (mis. keluhan dicatat, atau permintaan yang tak bisa dijawab otomatis).',
  ].filter(Boolean).join('\n')
}

export async function runIntake(input: {
  from: string
  text: string
  history: Array<{ role: 'user' | 'assistant'; content: string }>
  identity: Identity
  probeCount: number
  intent: Intent
}): Promise<IntakeDecision> {
  const forceConclude = input.probeCount >= config.intake.maxProbes
  try {
    const raw = await chat({
      system: systemPrompt(input.identity, input.intent, forceConclude),
      messages: [...input.history, { role: 'user', content: input.text }],
      maxTokens: 400,
    })
    const parsed = IntakeSchema.safeParse(JSON.parse(stripFence(raw)))
    if (parsed.success) {
      const d = parsed.data
      if (forceConclude && !d.cukup) return forceConcludeDecision(input)
      return d
    }
    log.warn('Hasil intake tak sesuai skema, pakai fallback')
  } catch (e) {
    log.warn('Intake LLM gagal, pakai fallback', e instanceof Error ? e.message : e)
  }
  return forceConcludeDecision(input)
}

/** Fallback / paksa-simpulkan tanpa LLM: pakai intent + kamar yang diketahui. */
function forceConcludeDecision(input: {
  text: string
  identity: Identity
  intent: Intent
}): IntakeDecision {
  // Fallback (LLM gagal/parse error) → anggap relevan (jangan ghosting penghuni karena error sistem).
  if (input.intent === 'keluhan') {
    return {
      relevan_kos: true,
      cukup: true,
      balasan_penghuni: `Oke kak${input.identity.kamar ? `, kamar ${input.identity.kamar}` : ''}, aku teruskan ke teknisi ya.`,
      butuh_owner: true,
      kesimpulan: { tipe: 'keluhan', kamar: input.identity.kamar, ringkasan: input.text.slice(0, 160), kategori: 'ringan' },
    }
  }
  return {
    relevan_kos: true,
    cukup: true,
    balasan_penghuni: 'Baik kak, sudah aku catat ya. Nanti kami tindak lanjuti.',
    butuh_owner: true,
    kesimpulan: { tipe: 'lainnya', kamar: input.identity.kamar, ringkasan: input.text.slice(0, 160), kategori: null },
  }
}

// State percakapan: berapa pertanyaan sudah diajukan untuk topik yang sedang terbuka.
const probeState = new Map<string, number>()

/** Dipanggil saat buffer hening (gabungan bubble). Inti pipeline. */
export async function handleFlush(batch: { from: string; text: string; lastId: string }): Promise<void> {
  const { from, text } = batch
  emitActivity('whatsapp', `Pesan (gabungan) dari ${maskPhone(from)}`, { detail: text })

  const identity = await resolveIdentity(from)
  const mem = await getMemory(from)
  // WaMemory.history pakai { role, text, ts } — petakan ke ChatTurn { role, content }
  const history = mem.history.map((h) => ({ role: h.role, content: h.text }))
  const intent = await classifyIntent({ text, hasImage: false })
  await appendTurn(from, 'user', text)

  const probeCount = probeState.get(from) ?? 0
  const decision = await runIntake({ from, text, history, identity, probeCount, intent })

  // Bukan urusan kos → DIAM TOTAL: tidak membalas, tidak mencatat, tidak notif owner. Cuma dicatat di dashboard.
  if (!decision.relevan_kos) {
    probeState.delete(from)
    emitActivity('whatsapp', `Pesan non-kos dari ${maskPhone(from)} — diabaikan (tidak dibalas)`, { detail: text, level: 'warn' })
    return
  }

  if (!decision.cukup) {
    probeState.set(from, probeCount + 1)
    scheduleReply(from, decision.balasan_penghuni)
    await appendTurn(from, 'assistant', decision.balasan_penghuni)
    emitActivity('whatsapp', `Mengulik ${maskPhone(from)} (pertanyaan ${probeCount + 1})`, { detail: decision.balasan_penghuni })
    return
  }

  probeState.delete(from)
  const k = decision.kesimpulan
  let balasan = decision.balasan_penghuni
  try {
    if (k?.tipe === 'keluhan') {
      await handleComplaint({
        phone: from, kamar: k.kamar ?? identity.kamar,
        ringkasan: k.ringkasan, kategori: k.kategori ?? 'ringan',
        perluKonfirmasi: probeCount >= config.intake.maxProbes,
      })
    } else if (k?.tipe === 'tagihan') {
      balasan = await answerTagihan(identity.penghuni)
    } else if (decision.butuh_owner) {
      await notifyManager(`❓ Perlu perhatian dari ${identity.kamar ?? maskPhone(from)}: ${k?.ringkasan ?? text}`).catch(() => {})
    }
  } catch (e) {
    log.error('Gagal jalankan efek samping intake', e)
  }
  scheduleReply(from, balasan)
  await appendTurn(from, 'assistant', balasan)
  emitActivity('whatsapp', `Membalas ${maskPhone(from)}`, { detail: balasan, level: 'success' })
}
