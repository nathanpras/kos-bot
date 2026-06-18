/**
 * tools/simulate.test.ts
 * SIMULASI end-to-end TANPA API. Menjalankan pipeline ASLI (handleIncoming →
 * routing → admin/maintenance/followup) dengan batas luar dipalsukan in-memory:
 *   - Claude (llm-client)      → stub pintar (klasifikasi niat/keluhan, jawaban)
 *   - Firestore (firebase)     → toko data in-memory (penghuni/tagihan/maintenance)
 *   - WhatsApp (messenger)     → ditangkap jadi transkrip (tidak mengirim)
 *   - Vision (transfer-verifier) → hasil baca struk yang kita tentukan per skenario
 *
 * Logika bisnis (cocokkan pembayaran, kumulatif/sebagian/duplikat, kategorisasi
 * keluhan, ACC manager) berjalan SUNGGUHAN. Jalankan: npm run simulate
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

// --- State bersama + env, disiapkan sebelum modul mana pun di-import ---
const h = vi.hoisted(() => {
  process.env.MANAGER_WA_NUMBER = '628000000001'
  process.env.DRY_RUN = 'true'
  process.env.ANTHROPIC_API_KEY = ''
  type Line = { who: string; body: string }
  const store: Record<string, any[]> = { penghuni: [], tagihan: [], maintenance: [], properties: [], log: [] }
  const ctrl: { nextTransfer: any } = { nextTransfer: null }
  const transcript: Line[] = []
  return { store, ctrl, transcript }
})

// --- Claude (stub pintar, tanpa API) ---
vi.mock('../core/llm-client.js', () => {
  function intentFromText(t: string): string {
    const s = t.toLowerCase()
    if (/(tagihan|tunggakan|berapa.*(bayar|tagih)|nunggak)/.test(s)) return 'tanya_tagihan'
    if (/(mau|pengen|rencana|niat).*(bayar|transfer|lunas)/.test(s)) return 'mau_bayar'
    if (/(wifi|password|alamat|jam|aturan|fasilitas|kamar kosong|harga|deposit)/.test(s)) return 'tanya_umum'
    if (/(halo|hai|pagi|siang|sore|malam|makasih|terima kasih)/.test(s)) return 'basa_basi'
    return 'tanya_umum'
  }
  return {
    chat: vi.fn(async ({ system, messages }: any) => {
      const sys = String(system).toLowerCase()
      const user = String(messages[messages.length - 1]?.content ?? '')
      if (sys.includes('klasifikasikan niat')) return JSON.stringify({ intent: intentFromText(user) })
      if (sys.includes('klasifikasikan keluhan')) {
        const t = user.toLowerCase()
        const berat = /(ac|bocor|kebocoran|konslet|korslet|mati|banjir|tidak dingin|ga dingin|gak dingin|listrik)/.test(t)
        const km = user.match(/\bkamar\s*([0-9]{1,3}[a-z]?)\b/i)
        return JSON.stringify({ masalah: user.trim().slice(0, 120), kategori: berat ? 'berat' : 'ringan', kamar: km ? km[1] : null })
      }
      if (sys.includes('status tagihan')) {
        const m = user.match(/belum lunas:\s*(.+?)\.\s*Sampaikan/i)
        const detail = m ? m[1] : 'tagihanmu'
        return `Halo kak 🙏 ini tagihan yang belum lunas: ${detail}. Kalau sudah bayar, kirim bukti transfernya ya!`
      }
      // jawaban umum (resepsionis) — disimulasikan
      return '[simulasi-AI] Halo kak! Untuk info kos (wifi, fasilitas, dll) aku bantu jawab dari data kos ya. Ada lagi yang bisa dibantu? 🙏'
    }),
    vision: vi.fn(async () => '{}'),
  }
})

// --- Vision baca struk → hasil yang kita kontrol per skenario ---
vi.mock('../agents/admin-agent/transfer-verifier.js', () => ({
  extractTransferData: vi.fn(async () => h.ctrl.nextTransfer),
}))

// --- Firestore in-memory (logika db.ts ASLI berjalan di atasnya) ---
vi.mock('../core/firebase.js', () => {
  function fakeDb(store: Record<string, any[]>) {
    return {
      collection(name: string) {
        store[name] ??= []
        const col = store[name]
        return {
          async get() {
            return { docs: col.map((d) => ({ id: d.id, data: () => d })) }
          },
          doc(id: string) {
            return {
              async update(partial: any) {
                const d = col.find((x) => x.id === id)
                if (d) Object.assign(d, partial)
              },
            }
          },
          async add(obj: any) {
            const id = `${name}_${col.length + 1}`
            col.push({ id, ...obj })
            return { id }
          },
          count() {
            return { async get() { return { data: () => ({ count: col.length }) } } }
          },
        }
      },
    }
  }
  return {
    getDb: () => fakeDb(h.store),
    hasFirebaseCredentials: () => true,
    writeLog: vi.fn(async (text: string, color: string) => { h.store.log.push({ text, color }) }),
  }
})

// --- WhatsApp keluar → ditangkap (normalizePhone tetap asli) ---
vi.mock('../core/messenger.js', async (importActual) => {
  const actual = await importActual<typeof import('../core/messenger.js')>()
  return {
    normalizePhone: actual.normalizePhone,
    isValidPhone: actual.isValidPhone,
    sendText: vi.fn(async (to: string, body: string) => { h.transcript.push({ who: to, body }) }),
    notifyManager: vi.fn(async (body: string) => { h.transcript.push({ who: 'MANAGER', body }) }),
    markReadAndTyping: vi.fn(async () => {}),
    downloadMedia: vi.fn(async () => ({ base64: 'ZmFrZQ==', mimeType: 'image/jpeg' })),
  }
})

// --- Memori percakapan in-memory ---
vi.mock('../core/memory.js', () => {
  const mem = new Map<string, any[]>()
  return {
    getMemory: vi.fn(async (phone: string) => ({ phone, history: mem.get(phone) ?? [], updatedAt: '' })),
    appendTurn: vi.fn(async (phone: string, role: string, text: string) => {
      const a = mem.get(phone) ?? []
      a.push({ role, text, ts: '' })
      mem.set(phone, a)
    }),
  }
})

// --- Activity (dashboard) → diabaikan ---
vi.mock('../core/activity.js', () => ({
  emitActivity: vi.fn(),
  maskPhone: (s: string) => (s ? s.slice(0, 4) + '***' + s.slice(-2) : s),
  onActivity: vi.fn(() => () => {}),
  getRecentActivity: () => [],
}))

import { handleIncoming } from '../agents/whatsapp-agent/handle.js'

const BUDI = '081234567890'
const MANAGER = '628000000001'

function seed() {
  h.store.penghuni = [{ id: 'p1', nama: 'Budi Santoso', kamar: '3', hp: BUDI, masuk: '2026-01-05', property_id: 'prop1' }]
  h.store.tagihan = [{ id: 't1', penghuni: 'Budi Santoso', kamar: '3', bulan: 'Juni 2026', jumlah: 1500000, status: 'belum', property_id: 'prop1', createdAt: '2026-06-01' }]
  h.store.properties = [{ id: 'prop1', nama: 'Raffles Kos 23', alamat: 'Jl. Waru Raya No.23', no_hp: MANAGER, is_default: true, created_at: '2026-01-01' }]
  h.store.maintenance = []
  h.store.log = []
  h.ctrl.nextTransfer = null
  h.transcript.length = 0
}

function msgText(from: string, text: string) {
  return { id: 'wamid.' + Math.random().toString(36).slice(2), from, text, kind: 'text' as const, hasImage: false }
}
function msgImage(from: string, text = '') {
  return { id: 'wamid.' + Math.random().toString(36).slice(2), from, text, kind: 'image' as const, hasImage: true, imageId: 'img1' }
}

async function run(title: string, msg: any) {
  console.log(`\n━━━━━━ ${title} ━━━━━━`)
  const masuk = msg.hasImage ? `[kirim foto bukti transfer]${msg.text ? ' ' + msg.text : ''}` : msg.text
  console.log(`👤 ${msg.from}: ${masuk}`)
  await handleIncoming(msg)
  for (const l of h.transcript) {
    const tujuan = l.who === 'MANAGER' ? '📨 ke OWNER' : `🤖 ke ${l.who}`
    console.log(`${tujuan}: ${l.body.replace(/\n/g, '\n            ')}`)
  }
}

beforeEach(seed)

describe('Simulasi operasional Kos Manager AI (tanpa API)', () => {
  it('1) Calon penghuni tanya fasilitas → resepsionis menjawab (tanya_umum)', async () => {
    await run('Calon tanya fasilitas', msgText('6285700000001', 'halo kak, wifi sama fasilitas kamarnya apa aja ya?'))
    expect(h.transcript.length).toBeGreaterThan(0)
  })

  it('2) Penghuni tanya tagihan → sebut nominal NYATA dari data', async () => {
    await run('Penghuni tanya tagihan', msgText(BUDI, 'kak tagihan saya bulan ini berapa ya?'))
    expect(h.transcript.some((l) => l.body.includes('1.500.000'))).toBe(true)
  })

  it('3) Mau bayar → diminta kirim bukti transfer', async () => {
    await run('Mau bayar', msgText(BUDI, 'kak saya mau bayar kosan'))
    expect(h.transcript.some((l) => /bukti|struk/i.test(l.body))).toBe(true)
  })

  it('4) Bukti transfer PAS → auto-LUNAS (tagihan berubah)', async () => {
    h.ctrl.nextTransfer = { is_bukti_transfer: true, nominal: 1500000, nama_pengirim: 'Budi Santoso', bank_tujuan: 'BCA', tanggal: '16/06/2026' }
    await run('Bukti transfer pas (Rp1.500.000)', msgImage(BUDI))
    expect(h.store.tagihan[0].status).toBe('lunas')
    expect(h.transcript.some((l) => /LUNAS/.test(l.body))).toBe(true)
  })

  it('5) Bukti transfer SEBAGIAN → tercatat kurang + lapor owner', async () => {
    h.ctrl.nextTransfer = { is_bukti_transfer: true, nominal: 500000, nama_pengirim: 'Budi Santoso', bank_tujuan: 'BCA', tanggal: '16/06/2026' }
    await run('Bukti transfer sebagian (Rp500.000 dari Rp1.500.000)', msgImage(BUDI))
    expect(h.store.tagihan[0].status).toBe('kurang')
    expect(h.store.tagihan[0].jumlah_bayar).toBe(500000)
    expect(h.transcript.some((l) => l.who === 'MANAGER')).toBe(true)
  })

  it('6) Keluhan AC → dicatat ke maintenance (berat/high) + notif owner', async () => {
    await run('Keluhan kerusakan', msgText(BUDI, 'kak ac kamar 3 ga dingin parah dari kemarin'))
    expect(h.store.maintenance.length).toBe(1)
    expect(h.store.maintenance[0].prioritas).toBe('high')
    expect(h.transcript.some((l) => l.who === 'MANAGER')).toBe(true)
  })

  it('7) Owner ACC "selesai 1" → status keluhan jadi selesai', async () => {
    h.store.maintenance = [{ id: 'm1', kamar: '3', deskripsi: 'AC tidak dingin', status: 'open', prioritas: 'high', tgl: '2026-06-16', property_id: 'prop1' }]
    await run('Owner ACC keluhan', msgText(MANAGER, 'selesai 1'))
    expect(h.store.maintenance[0].status).toBe('selesai')
    expect(h.transcript.some((l) => /selesai/i.test(l.body))).toBe(true)
  })
})
