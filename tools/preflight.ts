/**
 * tools/preflight.ts
 * Cek kesiapan kredensial untuk tes LIVE — aman & READ-ONLY (default tidak mengirim WA apa pun).
 *
 * Memeriksa 4 hal yang saling independen, masing-masing dilaporkan terpisah:
 *   1. ENV       — variabel di .env sudah terisi?
 *   2. Anthropic — API key valid (chat mini "ping" → balas)?
 *   3. Firebase  — service account valid + bisa baca Firestore (hitung beberapa collection)?
 *   4. WhatsApp  — access token valid (GET metadata nomor; TIDAK mengirim pesan)?
 *
 * Opsi:
 *   --send   Kirim 1 pesan WA tes ke MANAGER_WA_NUMBER (BUTUH DRY_RUN=false). Default: tidak.
 *
 * Jalankan: npm run preflight   (atau: npx tsx tools/preflight.ts --send)
 */
import axios from 'axios'
import { config } from '../core/config.js'
import { chat } from '../core/llm-client.js'
import { getDb, hasFirebaseCredentials } from '../core/firebase.js'

const SEND = process.argv.includes('--send')

type Status = 'OK' | 'SKIP' | 'FAIL'
const results: Array<{ nama: string; status: Status; detail: string }> = []
function record(nama: string, status: Status, detail: string) {
  results.push({ nama, status, detail })
}

const mask = (s: string) => (s ? s.slice(0, 4) + '…' + s.slice(-2) : '(kosong)')

// 1. ENV ---------------------------------------------------------------------
function checkEnv() {
  const wajib: Array<[string, string]> = [
    ['GEMINI_API_KEY', config.geminiApiKey],
    ['WA_PHONE_NUMBER_ID', config.wa.phoneNumberId],
    ['WA_ACCESS_TOKEN', config.wa.accessToken],
    ['WA_VERIFY_TOKEN', config.wa.verifyToken],
    ['MANAGER_WA_NUMBER', config.managerWaNumber],
  ]
  const kosong = wajib.filter(([, v]) => !v).map(([k]) => k)
  const fb = hasFirebaseCredentials() ? 'serviceAccount ada' : 'serviceAccount TIDAK ADA'
  const detail =
    `DRY_RUN=${config.dryRun}, model=${config.geminiModel}, ${fb}` +
    (kosong.length ? ` — kosong: ${kosong.join(', ')}` : ' — semua env inti terisi')
  record('ENV', kosong.length ? 'FAIL' : 'OK', detail)
}

// 2. Gemini ------------------------------------------------------------------
async function checkGemini() {
  if (!config.geminiApiKey) return record('Gemini', 'SKIP', 'GEMINI_API_KEY kosong')
  try {
    const reply = await chat({
      system: 'Balas HANYA dengan kata: pong',
      messages: [{ role: 'user', content: 'ping' }],
      maxTokens: 16,
    })
    record('Gemini', 'OK', `model menjawab: "${reply.trim().slice(0, 30)}"`)
  } catch (e) {
    record('Gemini', 'FAIL', errMsg(e))
  }
}

// 3. Firebase ----------------------------------------------------------------
async function checkFirebase() {
  if (!hasFirebaseCredentials())
    return record('Firebase', 'SKIP', `serviceAccount tidak ada di ${config.firebase.credentialsPath}`)
  try {
    const db = getDb()
    const cols = ['kamar', 'penghuni', 'tagihan', 'maintenance', 'properties']
    const counts: string[] = []
    for (const c of cols) {
      const snap = await db.collection(c).count().get()
      counts.push(`${c}=${snap.data().count}`)
    }
    record('Firebase', 'OK', counts.join(', '))
  } catch (e) {
    record('Firebase', 'FAIL', errMsg(e))
  }
}

// 4. WhatsApp (read-only metadata) -------------------------------------------
async function checkWhatsApp() {
  if (!config.wa.accessToken || !config.wa.phoneNumberId)
    return record('WhatsApp', 'SKIP', 'WA_ACCESS_TOKEN / WA_PHONE_NUMBER_ID kosong')
  try {
    const url = `https://graph.facebook.com/${config.wa.apiVersion}/${config.wa.phoneNumberId}`
    const res = await axios.get(url, {
      params: { fields: 'display_phone_number,verified_name,quality_rating' },
      headers: { Authorization: `Bearer ${config.wa.accessToken}` },
    })
    const d = res.data ?? {}
    record(
      'WhatsApp',
      'OK',
      `nomor=${d.display_phone_number ?? '?'}, nama=${d.verified_name ?? '?'}, kualitas=${d.quality_rating ?? '?'}`,
    )
  } catch (e) {
    record('WhatsApp', 'FAIL', errMsg(e))
  }
}

// 5. Kirim WA tes (opsional, butuh --send + DRY_RUN=false) --------------------
async function maybeSend() {
  if (!SEND) return
  if (config.dryRun)
    return record('Kirim tes', 'SKIP', 'DRY_RUN=true → tidak mengirim sungguhan (set DRY_RUN=false untuk tes nyata)')
  if (!config.managerWaNumber) return record('Kirim tes', 'SKIP', 'MANAGER_WA_NUMBER kosong')
  try {
    const { sendText } = await import('../core/messenger.js')
    const ts = new Date().toLocaleString('id-ID')
    await sendText(config.managerWaNumber, `🤖 Tes preflight Kos Manager AI — ${ts}. Kalau pesan ini sampai, WA Cloud API sudah jalan.`)
    record('Kirim tes', 'OK', `terkirim ke ${mask(config.managerWaNumber)}`)
  } catch (e) {
    record('Kirim tes', 'FAIL', errMsg(e))
  }
}

function errMsg(e: unknown): string {
  if (axios.isAxiosError(e)) {
    const apiErr = e.response?.data?.error
    return apiErr ? `${apiErr.message} (code ${apiErr.code ?? '?'})` : e.message
  }
  return e instanceof Error ? e.message : String(e)
}

async function main() {
  console.log('=== PREFLIGHT KOS MANAGER AI ===\n')
  checkEnv()
  await checkGemini()
  await checkFirebase()
  await checkWhatsApp()
  await maybeSend()

  console.log('')
  const icon: Record<Status, string> = { OK: '✅', SKIP: '⏭️ ', FAIL: '❌' }
  for (const r of results) console.log(`${icon[r.status]} ${r.nama.padEnd(12)} ${r.detail}`)

  const fails = results.filter((r) => r.status === 'FAIL')
  const skips = results.filter((r) => r.status === 'SKIP')
  console.log('')
  if (fails.length) {
    console.log(`❌ ${fails.length} cek GAGAL — perbaiki dulu sebelum tes live.`)
    process.exit(1)
  }
  console.log(`✅ Semua cek aktif lulus${skips.length ? ` (${skips.length} dilewati: belum dikonfigurasi)` : ''}.`)
}

main().catch((e) => {
  console.error('Preflight error tak terduga:', e)
  process.exit(1)
})
