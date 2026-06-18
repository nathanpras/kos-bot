/**
 * core/memory.ts
 * State percakapan per nomor WA penghuni, disimpan di Firestore collection `wa_memory`
 * (doc id = nomor WA ternormalisasi). Hanya menyimpan N pesan terakhir agar ringkas.
 *
 * Mode dev tanpa Firebase: fallback ke memory in-process (hilang saat restart),
 * supaya WhatsApp Agent tetap bisa dites tanpa service account.
 */
import { getDb, hasFirebaseCredentials } from './firebase.js'
import { normalizePhone } from './messenger.js'
import { createLogger } from './logger.js'
import type { WaMemory } from './types.js'

const log = createLogger('Memory')
const MAX_HISTORY = 12
const COLLECTION = 'wa_memory'

// Fallback in-memory untuk mode dev (kalau Firebase belum dikonfigurasi).
const local = new Map<string, WaMemory>()

function empty(phone: string): WaMemory {
  return { phone, history: [], updatedAt: new Date().toISOString() }
}

export async function getMemory(rawPhone: string): Promise<WaMemory> {
  const phone = normalizePhone(rawPhone)
  if (!hasFirebaseCredentials()) {
    return local.get(phone) ?? empty(phone)
  }
  try {
    const snap = await getDb().collection(COLLECTION).doc(phone).get()
    return snap.exists ? (snap.data() as WaMemory) : empty(phone)
  } catch (e) {
    log.warn('Gagal baca memory, pakai kosong', e)
    return empty(phone)
  }
}

/** Tambah satu giliran percakapan lalu simpan (trim ke MAX_HISTORY). */
export async function appendTurn(
  rawPhone: string,
  role: 'user' | 'assistant',
  text: string,
  lastIntent?: string,
): Promise<WaMemory> {
  const phone = normalizePhone(rawPhone)
  const mem = await getMemory(phone)
  mem.history.push({ role, text, ts: new Date().toISOString() })
  if (mem.history.length > MAX_HISTORY) mem.history = mem.history.slice(-MAX_HISTORY)
  if (lastIntent) mem.lastIntent = lastIntent
  mem.updatedAt = new Date().toISOString()

  if (!hasFirebaseCredentials()) {
    local.set(phone, mem)
    return mem
  }
  try {
    await getDb().collection(COLLECTION).doc(phone).set(mem)
  } catch (e) {
    log.warn('Gagal simpan memory ke Firestore', e)
    local.set(phone, mem)
  }
  return mem
}
