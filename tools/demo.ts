/**
 * tools/demo.ts
 * MODE DEMO untuk dashboard live — TANPA API.
 * Menyalakan server WhatsApp Agent (dashboard di http://localhost:3000/dashboard)
 * lalu MEMUTAR ulang skenario contoh sebagai event aktivitas, supaya agent di
 * dashboard "bergerak" walau WhatsApp/Claude/Firebase belum tersambung.
 *
 * Catatan: ini PEMUTARAN VISUAL (event saja). Bukti logika asli ada di `npm run simulate`.
 * Jalankan: npm run demo  → buka http://localhost:3000/dashboard → Ctrl+C untuk berhenti.
 */
import '../agents/whatsapp-agent/index.js' // memulai express + app.listen(PORT)
import { emitActivity, maskPhone, type AgentName, type ActivityLevel } from '../core/activity.js'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

type Step = { agent: AgentName; action: string; detail?: string; level?: ActivityLevel; wait?: number }

const CALON = maskPhone('6285700000001')
const BUDI = maskPhone('081234567890')

const skenario: Step[] = [
  { agent: 'system', action: '🎬 MODE DEMO — memutar skenario contoh (tanpa API)', level: 'info', wait: 1200 },

  // 1. Calon tanya fasilitas
  { agent: 'whatsapp', action: `Pesan masuk dari ${CALON}`, detail: 'halo kak, wifi & fasilitas kamarnya apa aja?', wait: 900 },
  { agent: 'whatsapp', action: 'Routing → tanya_umum', wait: 700 },
  { agent: 'whatsapp', action: `Membalas ${CALON}`, detail: 'Info wifi & fasilitas dari data kos', level: 'success', wait: 1600 },

  // 2. Tanya tagihan
  { agent: 'whatsapp', action: `Pesan masuk dari ${BUDI}`, detail: 'tagihan saya bulan ini berapa?', wait: 900 },
  { agent: 'whatsapp', action: 'Routing → tanya_tagihan', wait: 700 },
  { agent: 'whatsapp', action: `Membalas ${BUDI}`, detail: 'Juni 2026: Rp1.500.000 (belum)', level: 'success', wait: 1600 },

  // 3. Bukti transfer pas → LUNAS (kurir ke admin)
  { agent: 'whatsapp', action: `Pesan masuk dari ${BUDI}`, detail: '[foto] bukti transfer', wait: 800 },
  { agent: 'whatsapp', action: 'Bukti transfer diteruskan ke admin', wait: 1000 },
  { agent: 'admin', action: `Memeriksa bukti transfer dari ${BUDI}`, detail: 'Budi Santoso, kamar 3', wait: 1200 },
  { agent: 'admin', action: 'Pembayaran Budi tercatat LUNAS', detail: 'Juni 2026 — Rp1.500.000', level: 'success', wait: 1800 },

  // 4. Bukti transfer sebagian
  { agent: 'whatsapp', action: `Pesan masuk dari ${BUDI}`, detail: '[foto] bukti transfer', wait: 800 },
  { agent: 'whatsapp', action: 'Bukti transfer diteruskan ke admin', wait: 1000 },
  { agent: 'admin', action: 'Pembayaran SEBAGIAN tercatat', detail: 'Dibayar Rp500.000, sisa Rp1.000.000', level: 'warn', wait: 1200 },
  { agent: 'admin', action: 'Lapor ke owner (pembayaran sebagian)', level: 'warn', wait: 1800 },

  // 5. Keluhan → maintenance (kurir ke maintenance)
  { agent: 'whatsapp', action: `Pesan masuk dari ${BUDI}`, detail: 'ac kamar 3 ga dingin parah', wait: 800 },
  { agent: 'whatsapp', action: 'Keluhan diteruskan ke maintenance', wait: 1000 },
  { agent: 'maintenance', action: `Menganalisis keluhan dari ${BUDI}`, detail: 'ac kamar 3 ga dingin', wait: 1200 },
  { agent: 'maintenance', action: 'Keluhan kamar 3 dicatat (berat)', detail: 'AC tidak dingin — prioritas high', level: 'warn', wait: 1500 },
  { agent: 'maintenance', action: 'Lapor ke owner (🔴 berat)', level: 'warn', wait: 1800 },

  // 6. Followup ACC
  { agent: 'followup', action: 'Mengingatkan 1 keluhan belum selesai', level: 'warn', wait: 1200 },
  { agent: 'followup', action: 'Owner ACC → kamar 3 ditandai selesai ✅', detail: 'AC tidak dingin', level: 'success', wait: 2000 },
]

async function main() {
  await sleep(800)
  console.log('\n🎬 DEMO aktif. Buka di browser:  http://localhost:3000/dashboard')
  console.log('   (Skenario diputar berulang. Tekan Ctrl+C untuk berhenti.)\n')
  let putaran = 0
  // eslint-disable-next-line no-constant-condition
  while (true) {
    putaran++
    emitActivity('system', `— Putaran demo #${putaran} —`)
    for (const s of skenario) {
      emitActivity(s.agent, s.action, { detail: s.detail, level: s.level })
      await sleep(s.wait ?? 1000)
    }
    await sleep(4000)
  }
}

main().catch((e) => {
  console.error('Demo error:', e)
  process.exit(1)
})
