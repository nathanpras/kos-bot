/**
 * agents/followup-agent/commands.ts
 * Parser perintah manager (berbasis kata kunci, bukan LLM → deterministik & murah).
 */
export type ManagerCommand =
  | { kind: 'list' }
  | { kind: 'ack'; by: 'nomor'; nomor: number }
  | { kind: 'ack'; by: 'kamar'; kamar: string }
  | { kind: 'unknown' }

const ACK_WORDS = ['selesai', 'beres', 'acc', 'kelar', 'done']
const LIST_WORDS = ['keluhan', 'belum selesai', 'belum kelar', 'open', 'daftar', 'list']

export function parseManagerCommand(text: string): ManagerCommand {
  const t = (text || '').trim().toLowerCase()
  if (!t) return { kind: 'unknown' }

  // Hanya kata kunci eksplisit. JANGAN pakai 'apa'/'?' — itu membajak pertanyaan biasa
  // dari nomor manager (mis. "harganya berapa" mengandung "ber-APA").
  const isListPhrase = LIST_WORDS.some((w) => t.includes(w))
  const hasAckWord = ACK_WORDS.some((w) => new RegExp(`\\b${w}\\b`).test(t))
  const kamarMatch = t.match(/kamar\s*([0-9]{1,3}[a-z]?)/)
  const nomorMatch = t.match(/\b([0-9]{1,2})\b/)

  // ACC hanya kalau ada kata aksi + target, dan bukan kalimat tanya/daftar.
  if (hasAckWord && !isListPhrase && (kamarMatch || nomorMatch)) {
    if (kamarMatch) return { kind: 'ack', by: 'kamar', kamar: kamarMatch[1] }
    return { kind: 'ack', by: 'nomor', nomor: Number(nomorMatch![1]) }
  }
  if (isListPhrase) return { kind: 'list' }
  return { kind: 'unknown' }
}
