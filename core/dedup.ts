/**
 * De-duplikasi id pesan masuk. WhatsApp Cloud API bisa mengirim ulang webhook
 * yang sama (retry) → tanpa ini, satu pesan diproses berkali-kali (balasan/record/
 * biaya dobel). Set ber-batas, in-memory; cukup menutup jendela retry Meta.
 */
export const SEEN_MAX = 2000
const seen = new Set<string>()

/** Return true kalau id BARU (belum pernah). false kalau duplikat. */
export function markSeen(id: string): boolean {
  if (!id) return true
  if (seen.has(id)) return false
  seen.add(id)
  if (seen.size > SEEN_MAX) {
    const oldest = seen.values().next().value
    if (oldest !== undefined) seen.delete(oldest)
  }
  return true
}

/** Hanya untuk test. */
export function _resetSeen(): void {
  seen.clear()
}
