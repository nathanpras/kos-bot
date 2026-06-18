# Resepsionis WhatsApp — Penyempurnaan — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Membuat WhatsApp Agent (resepsionis) sangat sempurna: jawaban akurat-spesifik-kos, paham maksud berbasis LLM, personal & manusiawi, dan tahan banting (anti-dobel, semua tipe pesan, pulih saat error).

**Architecture:** Logika murni dipindah dari `index.ts` (yang memanggil `app.listen`) ke modul-modul kecil terisolasi & mudah dites: `core/dedup.ts`, `core/kos-info.ts`, `whatsapp-agent/parse.ts`, `whatsapp-agent/handle.ts`, `whatsapp-agent/billing-answer.ts`. `index.ts` jadi tipis (wiring Express + panggil `handleIncoming`). Klasifikasi niat pakai fast-path kata kunci + LLM (JSON+Zod), mengikuti pola `complaint-handler.ts`.

**Tech Stack:** Node.js + TypeScript (tsx), Express, Anthropic SDK, Zod, Vitest, WhatsApp Cloud API.

> **Catatan git:** folder `kos-manager-ai` belum repo git. Untuk commit per task (disarankan), jalankan sekali: `git init && printf "node_modules/\nconfig/serviceAccount.json\n.env\n" >> .gitignore`. Kalau tidak pakai git, **lewati langkah Commit** di tiap task — gunakan hasil `npm test` sebagai gerbang verifikasi.

> **Catatan test:** `npm test` = `vitest run`. `config.dryRun` default `true` saat test (DRY_RUN tak diset) → tidak ada HTTP/WA nyata.

---

## File Structure (decomposition)

**Baru:**
- `core/dedup.ts` — de-dup id pesan (Set ber-batas). Tanggung jawab tunggal.
- `core/kos-info.ts` — baca + validasi `config/kos-info.json`, render ke teks prompt.
- `config/kos-info.json` — template fakta kos (diisi manager).
- `agents/whatsapp-agent/parse.ts` — `IncomingMessage` + `parseMessages` (tangkap `id`, `kind`).
- `agents/whatsapp-agent/handle.ts` — `handleIncoming` + handler per-niat (logika inti, testable).
- `agents/whatsapp-agent/billing-answer.ts` — `answerTagihan(penghuni)`.
- Test: `core/dedup.test.ts`, `core/kos-info.test.ts`, `agents/whatsapp-agent/parse.test.ts`,
  `agents/whatsapp-agent/router.test.ts`, `agents/whatsapp-agent/personality.test.ts`,
  `agents/whatsapp-agent/billing-answer.test.ts`.

**Diubah:**
- `core/messenger.ts` — tambah `markReadAndTyping`.
- `agents/whatsapp-agent/router.ts` — `Intent` baru + `fastIntent` + `classifyIntent`.
- `agents/whatsapp-agent/personality.ts` — `buildWhatsappSystemPrompt(ctx)`.
- `agents/whatsapp-agent/index.ts` — tipis: pakai `parse.ts` + `handle.ts`.

---

## Task 1: De-dup id pesan (`core/dedup.ts`)

**Files:**
- Create: `core/dedup.ts`
- Test: `core/dedup.test.ts`

- [ ] **Step 1: Tulis test yang gagal**

```ts
// core/dedup.test.ts
import { describe, it, expect, beforeEach } from 'vitest'
import { markSeen, _resetSeen, SEEN_MAX } from './dedup.js'

describe('markSeen', () => {
  beforeEach(() => _resetSeen())

  it('id baru → true, id sama lagi → false', () => {
    expect(markSeen('abc')).toBe(true)
    expect(markSeen('abc')).toBe(false)
  })

  it('id kosong → true (tidak bisa de-dup tanpa id)', () => {
    expect(markSeen('')).toBe(true)
  })

  it('LRU: id terlama terbuang saat melebihi kapasitas', () => {
    markSeen('first')
    for (let i = 0; i < SEEN_MAX; i++) markSeen('x' + i)
    // 'first' sudah terdorong keluar → dianggap baru lagi
    expect(markSeen('first')).toBe(true)
  })
})
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `npm test -- dedup`
Expected: FAIL — "Cannot find module './dedup.js'".

- [ ] **Step 3: Implementasi minimal**

```ts
// core/dedup.ts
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
```

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `npm test -- dedup`
Expected: PASS (3 tes).

- [ ] **Step 5: Commit** *(lewati kalau tanpa git)*

```bash
git add core/dedup.ts core/dedup.test.ts
git commit -m "feat(wa): de-dup id pesan masuk (anti proses dobel)"
```

---

## Task 2: Sumber fakta kos (`core/kos-info.ts` + template)

**Files:**
- Create: `config/kos-info.json`, `core/kos-info.ts`
- Test: `core/kos-info.test.ts`

- [ ] **Step 1: Buat template `config/kos-info.json`**

```json
{
  "_catatan": "Isi dengan data kos NYATA. Resepsionis WhatsApp memakai ini agar jawabannya akurat. Semua field opsional.",
  "wifi": { "ssid": "KOS-CONTOH", "password": "ganti-ini" },
  "jam": { "pagar_tutup": "23:00", "jam_tamu": "08:00-21:00", "jam_tenang": "22:00" },
  "rekening": [{ "bank": "BCA", "nomor": "1234567890", "atas_nama": "Nama Pemilik" }],
  "alamat": "Jl. Contoh No. 1, Kota",
  "fasilitas": ["Kamar mandi dalam", "AC", "Wifi", "Dapur bersama"],
  "aturan": ["Tamu lawan jenis tidak menginap", "Jaga kebersihan", "Bayar sebelum tgl 5"],
  "faq": [{ "q": "Boleh bawa hewan?", "a": "Maaf, untuk saat ini belum boleh ya kak." }],
  "catatan": "Info tambahan bebas untuk resepsionis."
}
```

- [ ] **Step 2: Tulis test yang gagal**

```ts
// core/kos-info.test.ts
import { describe, it, expect, beforeEach } from 'vitest'
import { loadKosInfo, kosInfoToPrompt, _clearKosInfoCache, type KosInfo } from './kos-info.js'

describe('loadKosInfo', () => {
  beforeEach(() => _clearKosInfoCache())
  it('membaca template dan mengembalikan objek', () => {
    const info = loadKosInfo()
    expect(info.wifi?.ssid).toBe('KOS-CONTOH')
    expect(info.aturan?.length).toBeGreaterThan(0)
  })
})

describe('kosInfoToPrompt', () => {
  it('memuat fakta penting di teks prompt', () => {
    const info: KosInfo = {
      wifi: { ssid: 'NET', password: 'rahasia123' },
      alamat: 'Jl. A',
      aturan: ['Sepi jam 10'],
      faq: [{ q: 'Parkir?', a: 'Ada' }],
    }
    const s = kosInfoToPrompt(info)
    expect(s).toContain('rahasia123')
    expect(s).toContain('Jl. A')
    expect(s).toContain('Parkir?')
  })
  it('objek kosong → penanda aman', () => {
    expect(kosInfoToPrompt({})).toContain('belum diisi')
  })
})
```

- [ ] **Step 3: Jalankan, pastikan gagal**

Run: `npm test -- kos-info`
Expected: FAIL — "Cannot find module './kos-info.js'".

- [ ] **Step 4: Implementasi**

```ts
// core/kos-info.ts
/**
 * Sumber fakta kos (wifi, jam, aturan, rekening, alamat, fasilitas, FAQ) dari
 * config/kos-info.json. Disuntik ke system prompt resepsionis agar jawabannya
 * akurat (tidak mengarang). File AI-owned (bukan schema web app).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { z } from 'zod'
import { createLogger } from './logger.js'

const log = createLogger('KosInfo')

export const KosInfoSchema = z
  .object({
    wifi: z.object({ ssid: z.string(), password: z.string() }).partial().optional(),
    jam: z.record(z.string()).optional(),
    rekening: z
      .array(z.object({ bank: z.string(), nomor: z.string(), atas_nama: z.string() }).partial())
      .optional(),
    alamat: z.string().optional(),
    fasilitas: z.array(z.string()).optional(),
    aturan: z.array(z.string()).optional(),
    faq: z.array(z.object({ q: z.string(), a: z.string() })).optional(),
    catatan: z.string().optional(),
  })
  .passthrough()
export type KosInfo = z.infer<typeof KosInfoSchema>

let cache: KosInfo | null = null

export function loadKosInfo(): KosInfo {
  if (cache) return cache
  try {
    const raw = readFileSync(resolve(process.cwd(), 'config/kos-info.json'), 'utf8')
    const parsed = KosInfoSchema.safeParse(JSON.parse(raw))
    if (!parsed.success) {
      log.warn('kos-info.json tidak sesuai skema, pakai kosong')
      cache = {}
    } else {
      cache = parsed.data
    }
  } catch (e) {
    log.warn('kos-info.json tidak terbaca, pakai kosong', e instanceof Error ? e.message : e)
    cache = {}
  }
  return cache
}

export function _clearKosInfoCache(): void {
  cache = null
}

/** Render fakta kos jadi blok teks ringkas untuk system prompt. */
export function kosInfoToPrompt(info: KosInfo): string {
  const lines: string[] = []
  if (info.alamat) lines.push(`Alamat: ${info.alamat}`)
  if (info.wifi?.ssid || info.wifi?.password)
    lines.push(`Wifi: SSID ${info.wifi?.ssid ?? '-'}, password ${info.wifi?.password ?? '-'}`)
  if (info.jam && Object.keys(info.jam).length)
    lines.push('Jam: ' + Object.entries(info.jam).map(([k, v]) => `${k} ${v}`).join(', '))
  if (info.rekening?.length)
    lines.push(
      'Rekening: ' + info.rekening.map((r) => `${r.bank ?? ''} ${r.nomor ?? ''} a.n. ${r.atas_nama ?? ''}`.trim()).join('; '),
    )
  if (info.fasilitas?.length) lines.push('Fasilitas: ' + info.fasilitas.join(', '))
  if (info.aturan?.length) lines.push('Aturan: ' + info.aturan.join('; '))
  if (info.faq?.length) lines.push('FAQ:\n' + info.faq.map((f) => `- ${f.q} → ${f.a}`).join('\n'))
  if (info.catatan) lines.push(`Catatan: ${info.catatan}`)
  return lines.length ? lines.join('\n') : '(info kos belum diisi)'
}
```

- [ ] **Step 5: Jalankan, pastikan lulus**

Run: `npm test -- kos-info`
Expected: PASS.

- [ ] **Step 6: Commit** *(opsional)*

```bash
git add core/kos-info.ts core/kos-info.test.ts config/kos-info.json
git commit -m "feat(wa): sumber fakta kos (kos-info.json) untuk jawaban akurat"
```

---

## Task 3: Mark-read + indikator mengetik (`core/messenger.ts`)

**Files:**
- Modify: `core/messenger.ts` (tambah fungsi di akhir file)
- Test: `core/messenger.test.ts`

- [ ] **Step 1: Tulis test yang gagal**

```ts
// core/messenger.test.ts
import { describe, it, expect } from 'vitest'
import { markReadAndTyping, normalizePhone } from './messenger.js'

describe('markReadAndTyping', () => {
  it('aman saat DRY_RUN / id kosong (tidak melempar)', async () => {
    await expect(markReadAndTyping('')).resolves.toBeUndefined()
    await expect(markReadAndTyping('wamid.test')).resolves.toBeUndefined()
  })
})

describe('normalizePhone (regression)', () => {
  it('0812 → 62812', () => {
    expect(normalizePhone('0812')).toBe('62812')
  })
})
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `npm test -- messenger`
Expected: FAIL — `markReadAndTyping` bukan fungsi / tak ada ekspor.

- [ ] **Step 3: Tambah fungsi di `core/messenger.ts`** (setelah `sendText`, sebelum `notifyManager`)

```ts
/**
 * Tandai pesan sudah dibaca + tampilkan indikator "mengetik…" ke penghuni.
 * Best-effort: error diabaikan; dilewati saat DRY_RUN atau id kosong.
 */
export async function markReadAndTyping(messageId: string): Promise<void> {
  if (!messageId || config.dryRun) return
  try {
    assertConfig(['whatsapp'])
    const url = `https://graph.facebook.com/${config.wa.apiVersion}/${config.wa.phoneNumberId}/messages`
    await axios.post(
      url,
      {
        messaging_product: 'whatsapp',
        status: 'read',
        message_id: messageId,
        typing_indicator: { type: 'text' },
      },
      { headers: { Authorization: `Bearer ${config.wa.accessToken}`, 'Content-Type': 'application/json' } },
    )
  } catch (e) {
    log.warn('Gagal markRead/typing (diabaikan)', axios.isAxiosError(e) ? e.response?.data : e)
  }
}
```

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `npm test -- messenger`
Expected: PASS.

- [ ] **Step 5: Commit** *(opsional)*

```bash
git add core/messenger.ts core/messenger.test.ts
git commit -m "feat(wa): markRead + indikator mengetik (terasa manusiawi)"
```

---

## Task 4: Klasifikasi niat (`agents/whatsapp-agent/router.ts`)

**Files:**
- Modify: `agents/whatsapp-agent/router.ts` (ganti `Intent`, tambah `fastIntent` + `classifyIntent`; pertahankan `routeMessage` lama sebagai dasar fast-path)
- Test: `agents/whatsapp-agent/router.test.ts`

- [ ] **Step 1: Tulis test yang gagal**

```ts
// agents/whatsapp-agent/router.test.ts
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../core/llm-client.js', () => ({
  chat: vi.fn(async () => '{"intent":"tanya_tagihan"}'),
}))

import { fastIntent, classifyIntent } from './router.js'

describe('fastIntent (tanpa LLM)', () => {
  it('foto + kata transfer → bukti_transfer', () => {
    expect(fastIntent({ text: 'sudah transfer kak', hasImage: true })).toBe('bukti_transfer')
  })
  it('keluhan AC → keluhan', () => {
    expect(fastIntent({ text: 'AC kamar 3 bocor', hasImage: false })).toBe('keluhan')
  })
  it('pertanyaan umum → null (perlu LLM)', () => {
    expect(fastIntent({ text: 'wifi passwordnya apa ya', hasImage: false })).toBeNull()
  })
})

describe('classifyIntent (pakai LLM saat ambigu)', () => {
  it('teks ambigu → hasil dari LLM (dimock = tanya_tagihan)', async () => {
    const intent = await classifyIntent({ text: 'tagihan bulan ini berapa ya', hasImage: false })
    expect(intent).toBe('tanya_tagihan')
  })
  it('fast-path tetap dipakai tanpa panggil LLM', async () => {
    expect(await classifyIntent({ text: 'AC bocor parah', hasImage: false })).toBe('keluhan')
  })
})
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `npm test -- router`
Expected: FAIL — `fastIntent`/`classifyIntent` belum ada.

- [ ] **Step 3: Ganti isi `agents/whatsapp-agent/router.ts`**

```ts
/**
 * agents/whatsapp-agent/router.ts
 * Klasifikasi niat pesan penghuni. fast-path kata kunci (murah, untuk kasus jelas)
 * + LLM (JSON+Zod) untuk yang ambigu. Fallback ke heuristik bila LLM gagal.
 */
import { z } from 'zod'
import { chat } from '../../core/llm-client.js'
import { createLogger } from '../../core/logger.js'

const log = createLogger('WA-Router')

export type Intent =
  | 'bukti_transfer'
  | 'tanya_tagihan'
  | 'mau_bayar'
  | 'keluhan'
  | 'tanya_umum'
  | 'basa_basi'
  | 'lainnya'

const TRANSFER_WORDS = ['transfer', 'tf', 'bayar', 'pembayaran', 'lunas', 'bukti', 'sudah kirim', 'udah kirim', 'struk']
const MAINTENANCE_WORDS = [
  'ac', 'rusak', 'bocor', 'mati', 'lampu', 'kunci', 'seret', 'macet', 'air', 'wastafel', 'kran', 'keran',
  'toilet', 'wc', 'kloset', 'kamar mandi', 'listrik', 'konslet', 'galon', 'pintu', 'jendela', 'komplain',
  'keluhan', 'tidak dingin', 'kurang dingin', 'gak dingin', 'ga dingin',
]

function contains(text: string, words: string[]): boolean {
  const t = text.toLowerCase()
  return words.some((w) => t.includes(w))
}

export interface RouteInput {
  text: string
  hasImage: boolean
}

/** Fast-path tanpa LLM. Return Intent untuk kasus jelas, atau null kalau perlu LLM. */
export function fastIntent({ text, hasImage }: RouteInput): Intent | null {
  if (hasImage && (contains(text, TRANSFER_WORDS) || text.trim() === '')) return 'bukti_transfer'
  if (hasImage && !contains(text, MAINTENANCE_WORDS)) return 'bukti_transfer'
  if (contains(text, MAINTENANCE_WORDS)) return 'keluhan'
  return null
}

const IntentSchema = z.object({
  intent: z.enum(['bukti_transfer', 'tanya_tagihan', 'mau_bayar', 'keluhan', 'tanya_umum', 'basa_basi', 'lainnya']),
})

const CLASSIFY_SYSTEM = [
  'Klasifikasikan niat pesan penghuni kos ke SATU label.',
  'Balas HANYA JSON: {"intent": "..."} tanpa teks lain.',
  'Label: bukti_transfer (mengaku sudah bayar/ada bukti), mau_bayar (mau/berniat bayar, belum ada bukti),',
  'tanya_tagihan (menanyakan jumlah/status tagihannya), keluhan (kerusakan/maintenance),',
  'tanya_umum (info kos: wifi, jam, aturan, alamat, fasilitas), basa_basi (sapaan/obrolan ringan),',
  'lainnya (di luar itu).',
].join(' ')

function stripFence(s: string): string {
  return s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
}

/** Klasifikasi akhir: fast-path dulu, LLM untuk ambigu, fallback heuristik. */
export async function classifyIntent(input: RouteInput): Promise<Intent> {
  const fast = fastIntent(input)
  if (fast) return fast
  if (!input.text.trim()) return 'lainnya'
  try {
    const raw = await chat({
      system: CLASSIFY_SYSTEM,
      messages: [{ role: 'user', content: input.text }],
      maxTokens: 40,
    })
    const parsed = IntentSchema.safeParse(JSON.parse(stripFence(raw)))
    if (parsed.success) return parsed.data.intent
    log.warn('Hasil klasifikasi tak sesuai skema, pakai fallback')
  } catch (e) {
    log.warn('Klasifikasi LLM gagal, pakai fallback', e instanceof Error ? e.message : e)
  }
  if (contains(input.text, TRANSFER_WORDS)) return 'mau_bayar'
  return 'tanya_umum'
}
```

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `npm test -- router`
Expected: PASS.

- [ ] **Step 5: Commit** *(opsional)*

```bash
git add agents/whatsapp-agent/router.ts agents/whatsapp-agent/router.test.ts
git commit -m "feat(wa): klasifikasi niat LLM + fast-path (paham maksud akurat)"
```

---

## Task 5: Parse pesan dengan id + kind (`agents/whatsapp-agent/parse.ts`)

**Files:**
- Create: `agents/whatsapp-agent/parse.ts`
- Test: `agents/whatsapp-agent/parse.test.ts`

- [ ] **Step 1: Tulis test yang gagal**

```ts
// agents/whatsapp-agent/parse.test.ts
import { describe, it, expect } from 'vitest'
import { parseMessages } from './parse.js'

function wrap(messages: any[]) {
  return { entry: [{ changes: [{ value: { messages } }] }] }
}

describe('parseMessages', () => {
  it('teks → kind text + ambil id', () => {
    const r = parseMessages(wrap([{ id: 'wamid.1', from: '628', type: 'text', text: { body: 'halo' } }]))
    expect(r[0]).toMatchObject({ id: 'wamid.1', from: '628', kind: 'text', text: 'halo', hasImage: false })
  })
  it('foto → kind image + imageId + caption', () => {
    const r = parseMessages(wrap([{ id: 'i1', from: '628', type: 'image', image: { id: 'm1', caption: 'ini' } }]))
    expect(r[0]).toMatchObject({ kind: 'image', hasImage: true, imageId: 'm1', text: 'ini' })
  })
  it('voice note → kind audio', () => {
    const r = parseMessages(wrap([{ id: 'a1', from: '628', type: 'audio', audio: { id: 'x' } }]))
    expect(r[0].kind).toBe('audio')
    expect(r[0].hasImage).toBe(false)
  })
  it('payload status (bukan pesan) → array kosong', () => {
    expect(parseMessages({ entry: [{ changes: [{ value: { statuses: [{ id: 's' }] } }] }] })).toEqual([])
  })
})
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `npm test -- parse`
Expected: FAIL — modul belum ada.

- [ ] **Step 3: Implementasi**

```ts
// agents/whatsapp-agent/parse.ts
/**
 * Ekstrak pesan dari payload WhatsApp Cloud API menjadi bentuk internal.
 * Menangkap `id` (untuk de-dup) dan `kind` (untuk menangani tiap tipe pesan).
 */
export type MsgKind = 'text' | 'image' | 'audio' | 'document' | 'sticker' | 'location' | 'contacts' | 'unknown'

export interface IncomingMessage {
  id: string
  from: string
  text: string
  kind: MsgKind
  hasImage: boolean
  imageId?: string
}

const KNOWN: MsgKind[] = ['text', 'image', 'audio', 'document', 'sticker', 'location', 'contacts']

export function parseMessages(body: any): IncomingMessage[] {
  const out: IncomingMessage[] = []
  for (const entry of body?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      for (const msg of change?.value?.messages ?? []) {
        const kind: MsgKind = KNOWN.includes(msg.type) ? msg.type : 'unknown'
        if (kind === 'image') {
          out.push({
            id: msg.id ?? '',
            from: msg.from,
            text: msg.image?.caption ?? '',
            kind,
            hasImage: true,
            imageId: msg.image?.id,
          })
        } else {
          out.push({
            id: msg.id ?? '',
            from: msg.from,
            text: kind === 'text' ? (msg.text?.body ?? '') : '',
            kind,
            hasImage: false,
          })
        }
      }
    }
  }
  return out
}
```

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `npm test -- parse`
Expected: PASS.

- [ ] **Step 5: Commit** *(opsional)*

```bash
git add agents/whatsapp-agent/parse.ts agents/whatsapp-agent/parse.test.ts
git commit -m "feat(wa): parseMessages tangkap id + kind (semua tipe pesan)"
```

---

## Task 6: System prompt berkonteks (`agents/whatsapp-agent/personality.ts`)

**Files:**
- Modify: `agents/whatsapp-agent/personality.ts`
- Test: `agents/whatsapp-agent/personality.test.ts`

- [ ] **Step 1: Tulis test yang gagal**

```ts
// agents/whatsapp-agent/personality.test.ts
import { describe, it, expect } from 'vitest'
import { buildWhatsappSystemPrompt } from './personality.js'

describe('buildWhatsappSystemPrompt', () => {
  it('menyuntik info kos + konteks penghuni', () => {
    const p = buildWhatsappSystemPrompt({
      kosInfo: 'Wifi: SSID NET, password rahasia123',
      penghuni: { nama: 'Budi', kamar: '3' },
    })
    expect(p).toContain('rahasia123')
    expect(p).toContain('Budi')
    expect(p).toContain('kamar 3')
    expect(p).toContain('jangan mengarang')
  })
  it('tetap valid tanpa konteks', () => {
    const p = buildWhatsappSystemPrompt()
    expect(p.length).toBeGreaterThan(0)
    expect(p).not.toContain('undefined')
  })
})
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `npm test -- personality`
Expected: FAIL — signature lama tak menerima ctx / tak ada `rahasia123`.

- [ ] **Step 3: Ganti isi `agents/whatsapp-agent/personality.ts`**

```ts
/**
 * agents/whatsapp-agent/personality.ts
 * System prompt resepsionis dari personalities.json + (opsional) konteks:
 * fakta kos (akurasi) & data penghuni (personal).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

interface Personalities {
  global: { nada: string; boleh: string[]; hindari: string[]; aturan: string[] }
  whatsapp: { nama: string; peran: string; sifat: string }
}

export interface WaPromptContext {
  /** Blok fakta kos hasil kosInfoToPrompt(). */
  kosInfo?: string
  /** Penghuni yang dikenali dari nomor WA (untuk sapaan personal). */
  penghuni?: { nama: string; kamar: string } | null
}

function load(): Personalities {
  const path = resolve(process.cwd(), 'config/personalities.json')
  return JSON.parse(readFileSync(path, 'utf8'))
}

export function buildWhatsappSystemPrompt(ctx: WaPromptContext = {}): string {
  const p = load()
  const g = p.global
  const a = p.whatsapp
  const lines = [
    `Kamu adalah "${a.nama}" untuk sebuah kos-kosan. ${a.peran}`,
    `Kepribadianmu: ${a.sifat}`,
    ``,
    `NADA BICARA: ${g.nada}`,
    `Frasa yang pas dipakai: ${g.boleh.join(' / ')}`,
    `JANGAN pakai kalimat kaku seperti: ${g.hindari.join(' / ')}`,
    ``,
    `ATURAN:`,
    ...g.aturan.map((r) => `- ${r}`),
    `- Balas dalam Bahasa Indonesia santai. Maksimal 2-3 kalimat kecuali memang perlu lebih.`,
  ]

  if (ctx.kosInfo) {
    lines.push(
      ``,
      `INFO KOS (sumber kebenaran — jawab pertanyaan umum HANYA dari sini):`,
      ctx.kosInfo,
      `- Kalau info yang ditanya TIDAK ADA di INFO KOS di atas, jangan mengarang. Bilang akan dicek dulu ke pengelola.`,
    )
  } else {
    lines.push(`- Kalau kamu tidak tahu info pasti soal kos, jangan mengarang; bilang akan dicek ke pengelola.`)
  }

  if (ctx.penghuni) {
    lines.push(``, `PENGHUNI INI: ${ctx.penghuni.nama}, kamar ${ctx.penghuni.kamar}. Sapa dengan nama bila pas.`)
  }

  return lines.join('\n')
}
```

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `npm test -- personality`
Expected: PASS.

- [ ] **Step 5: Commit** *(opsional)*

```bash
git add agents/whatsapp-agent/personality.ts agents/whatsapp-agent/personality.test.ts
git commit -m "feat(wa): system prompt suntik info kos + konteks penghuni"
```

---

## Task 7: Jawab tagihan dari data nyata (`agents/whatsapp-agent/billing-answer.ts`)

**Files:**
- Create: `agents/whatsapp-agent/billing-answer.ts`
- Test: `agents/whatsapp-agent/billing-answer.test.ts`

- [ ] **Step 1: Tulis test yang gagal**

```ts
// agents/whatsapp-agent/billing-answer.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../../core/db.js', () => ({ getAllTagihan: vi.fn() }))
vi.mock('../../core/llm-client.js', () => ({ chat: vi.fn(async () => 'Halo kak Budi, tagihan Juni Rp750.000 ya 🙏') }))

import { getAllTagihan } from '../../core/db.js'
import { answerTagihan } from './billing-answer.js'
import type { Penghuni, Tagihan } from '../../core/types.js'

const budi: Penghuni = { id: 'p1', nama: 'Budi', kamar: '3', hp: '628', masuk: '2026-01-01', property_id: 'x' }
const t = (over: Partial<Tagihan>): Tagihan => ({
  id: 't1', penghuni: 'Budi', kamar: '3', bulan: 'Juni', jumlah: 750000, status: 'belum',
  property_id: 'x', createdAt: '2026-06-01', ...over,
})

beforeEach(() => vi.clearAllMocks())

describe('answerTagihan', () => {
  it('penghuni null → minta nama/kamar', async () => {
    const r = await answerTagihan(null)
    expect(r.toLowerCase()).toContain('kamar')
  })
  it('ada tagihan belum lunas → balasan dari Claude (dimock)', async () => {
    ;(getAllTagihan as any).mockResolvedValue([t({})])
    const r = await answerTagihan(budi)
    expect(r).toContain('750')
  })
  it('semua lunas → balasan lunas', async () => {
    ;(getAllTagihan as any).mockResolvedValue([t({ status: 'lunas', jumlah_bayar: 750000 })])
    const r = await answerTagihan(budi)
    expect(r.toLowerCase()).toContain('lunas')
  })
})
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `npm test -- billing-answer`
Expected: FAIL — modul belum ada.

- [ ] **Step 3: Implementasi**

```ts
// agents/whatsapp-agent/billing-answer.ts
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
```

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `npm test -- billing-answer`
Expected: PASS.

- [ ] **Step 5: Commit** *(opsional)*

```bash
git add agents/whatsapp-agent/billing-answer.ts agents/whatsapp-agent/billing-answer.test.ts
git commit -m "feat(wa): jawab tagihan dari data Firestore nyata"
```

---

## Task 8: Logika inti per pesan (`agents/whatsapp-agent/handle.ts`)

**Files:**
- Create: `agents/whatsapp-agent/handle.ts`
- Test: `agents/whatsapp-agent/handle.test.ts`

Modul ini memindahkan logika penanganan dari `index.ts` agar bisa dites tanpa menyalakan server. Mengandalkan modul core/agent lain (dimock saat test).

- [ ] **Step 1: Tulis test yang gagal**

```ts
// agents/whatsapp-agent/handle.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../../core/dedup.js', () => ({ markSeen: vi.fn(() => true) }))
vi.mock('../../core/messenger.js', () => ({ sendText: vi.fn(), markReadAndTyping: vi.fn() }))
vi.mock('../../core/memory.js', () => ({ appendTurn: vi.fn(), getMemory: vi.fn(async () => ({ history: [] })) }))
vi.mock('../../core/db.js', () => ({ findPenghuniByPhone: vi.fn(async () => null) }))
vi.mock('../../core/activity.js', () => ({ emitActivity: vi.fn(), maskPhone: (s: string) => s }))
vi.mock('../../core/kos-info.js', () => ({ loadKosInfo: () => ({}), kosInfoToPrompt: () => 'INFO' }))
vi.mock('../../core/llm-client.js', () => ({ chat: vi.fn(async () => 'jawaban umum') }))
vi.mock('./router.js', () => ({ classifyIntent: vi.fn(async () => 'tanya_umum') }))
vi.mock('./billing-answer.js', () => ({ answerTagihan: vi.fn(async () => 'info tagihan') }))
vi.mock('../admin-agent/index.js', () => ({ handleTransferProof: vi.fn() }))
vi.mock('../maintenance-agent/index.js', () => ({ handleComplaint: vi.fn() }))

import { markSeen } from '../../core/dedup.js'
import { sendText } from '../../core/messenger.js'
import { classifyIntent } from './router.js'
import { handleIncoming } from './handle.js'

const base = { id: 'wamid.1', from: '628', text: 'halo', kind: 'text' as const, hasImage: false }

beforeEach(() => vi.clearAllMocks())

describe('handleIncoming', () => {
  it('pesan dobel (markSeen=false) → tidak diproses', async () => {
    ;(markSeen as any).mockReturnValueOnce(false)
    await handleIncoming(base)
    expect(classifyIntent).not.toHaveBeenCalled()
  })

  it('voice note → balasan khusus, tidak klasifikasi', async () => {
    await handleIncoming({ ...base, kind: 'audio', text: '' })
    expect(classifyIntent).not.toHaveBeenCalled()
    expect((sendText as any).mock.calls[0][1].toLowerCase()).toContain('voice note')
  })

  it('tanya_umum → balas (sendText terpanggil)', async () => {
    await handleIncoming(base)
    expect(sendText).toHaveBeenCalled()
  })
})
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `npm test -- handle`
Expected: FAIL — modul belum ada.

- [ ] **Step 3: Implementasi**

```ts
// agents/whatsapp-agent/handle.ts
/**
 * Logika inti penanganan satu pesan WA (dipisah dari index.ts agar testable).
 * Pipeline: de-dup → markRead/typing → kenali penghuni → klasifikasi → dispatch.
 */
import { createLogger } from '../../core/logger.js'
import { markSeen } from '../../core/dedup.js'
import { sendText, markReadAndTyping, notifyManager, downloadMedia } from '../../core/messenger.js'
import { appendTurn, getMemory } from '../../core/memory.js'
import { findPenghuniByPhone } from '../../core/db.js'
import { emitActivity, maskPhone } from '../../core/activity.js'
import { chat } from '../../core/llm-client.js'
import { loadKosInfo, kosInfoToPrompt } from '../../core/kos-info.js'
import { buildWhatsappSystemPrompt } from './personality.js'
import { classifyIntent, type Intent } from './router.js'
import { answerTagihan } from './billing-answer.js'
import type { IncomingMessage } from './parse.js'
import { handleTransferProof } from '../admin-agent/index.js'
import { handleComplaint } from '../maintenance-agent/index.js'
import type { Penghuni } from '../../core/types.js'

const log = createLogger('WA-Agent')

const UNSUPPORTED: Record<string, string> = {
  audio: 'Maaf kak, voice note belum bisa kami proses. Ketik aja pesannya ya 🙏',
  document: 'Maaf kak, dokumen belum bisa kami baca otomatis. Boleh ketik intinya di sini ya 🙏',
  sticker: 'Hehe 😄 ada yang bisa dibantu, kak?',
  location: 'Makasih lokasinya kak 🙏 ada yang bisa dibantu?',
  contacts: 'Noted kak 🙏 ada yang bisa dibantu?',
  unknown: 'Maaf kak, jenis pesannya belum bisa kami proses. Boleh ketik pesannya ya 🙏',
}

export async function handleIncoming(msg: IncomingMessage): Promise<void> {
  if (!markSeen(msg.id)) {
    log.info(`Pesan dobel diabaikan (id=${msg.id})`)
    return
  }
  emitActivity('whatsapp', `Pesan masuk dari ${maskPhone(msg.from)}`, {
    detail: msg.hasImage ? `[foto] ${msg.text}` : msg.text || `[${msg.kind}]`,
  })
  await markReadAndTyping(msg.id)

  // Tipe pesan yang belum didukung → balasan khusus, selesai.
  if (msg.kind !== 'text' && msg.kind !== 'image') {
    const reply = UNSUPPORTED[msg.kind] ?? UNSUPPORTED.unknown
    await sendText(msg.from, reply)
    await appendTurn(msg.from, 'assistant', reply, 'wa')
    return
  }

  const penghuni = await findPenghuniByPhone(msg.from).catch(() => null)
  const intent = await classifyIntent({ text: msg.text, hasImage: msg.hasImage })
  emitActivity('whatsapp', `Routing → ${intent}`)
  await appendTurn(msg.from, 'user', msg.hasImage ? `[foto] ${msg.text}` : msg.text)

  await dispatch(intent, msg, penghuni)
}

async function dispatch(intent: Intent, msg: IncomingMessage, penghuni: Penghuni | null): Promise<void> {
  switch (intent) {
    case 'bukti_transfer':
      return handleTransfer(msg)
    case 'mau_bayar':
      return askForProof(msg)
    case 'keluhan':
      return handleMaintenance(msg)
    case 'tanya_tagihan': {
      const reply = await answerTagihan(penghuni)
      await sendText(msg.from, reply)
      await appendTurn(msg.from, 'assistant', reply, 'admin')
      emitActivity('whatsapp', `Membalas ${maskPhone(msg.from)}`, { detail: reply, level: 'success' })
      return
    }
    default:
      return handleGeneral(msg, penghuni)
  }
}

async function askForProof(msg: IncomingMessage): Promise<void> {
  const reply = 'Siap kak! Kalau sudah transfer, kirim foto/struk buktinya ke sini ya biar kami cek 🙏'
  await sendText(msg.from, reply)
  await appendTurn(msg.from, 'assistant', reply, 'admin')
}

async function handleGeneral(msg: IncomingMessage, penghuni: Penghuni | null): Promise<void> {
  const system = buildWhatsappSystemPrompt({
    kosInfo: kosInfoToPrompt(loadKosInfo()),
    penghuni: penghuni ? { nama: penghuni.nama, kamar: penghuni.kamar } : null,
  })
  const mem = await getMemory(msg.from)
  const history = mem.history.map((h) => ({ role: h.role, content: h.text }))
  if (!history.length || history[history.length - 1].role !== 'user') {
    history.push({ role: 'user', content: msg.text || '(pesan kosong)' })
  }
  emitActivity('whatsapp', 'Menyusun jawaban...', { detail: msg.text })
  let reply: string
  try {
    reply = await chat({ system, messages: history })
  } catch {
    reply = 'Halo kak! Maaf ya, sistem kami lagi sibuk sebentar. Boleh diulang pesannya?'
  }
  await sendText(msg.from, reply)
  await appendTurn(msg.from, 'assistant', reply, 'wa')
  emitActivity('whatsapp', `Membalas ${maskPhone(msg.from)}`, { detail: reply, level: 'success' })
}

async function handleTransfer(msg: IncomingMessage): Promise<void> {
  if (!msg.hasImage || !msg.imageId) return askForProof(msg)
  const ack = 'Oke kak, bukti transfernya sudah kami terima ya 🙏 Sebentar kami cek dulu.'
  await sendText(msg.from, ack)
  await appendTurn(msg.from, 'assistant', ack, 'admin')
  try {
    const { base64, mimeType } = await downloadMedia(msg.imageId)
    const mt = mimeType.includes('png') ? 'image/png' : mimeType.includes('webp') ? 'image/webp' : 'image/jpeg'
    await handleTransferProof({ phone: msg.from, imageBase64: base64, mediaType: mt })
  } catch (e) {
    log.error('Gagal unduh/teruskan bukti transfer', e)
    await notifyManager(`⚠️ Ada bukti transfer dari ${msg.from} tapi gagal diunduh. Tolong cek manual.`).catch(() => {})
  }
}

async function handleMaintenance(msg: IncomingMessage): Promise<void> {
  const reply =
    'Aduh, maaf ya kak atas ketidaknyamanannya 🙏 Keluhannya sudah kami catat, nanti kami tindak lanjuti secepatnya ya.'
  await sendText(msg.from, reply)
  await appendTurn(msg.from, 'assistant', reply, 'maintenance')
  await handleComplaint({ phone: msg.from, text: msg.text })
}
```

> Catatan: `handleTransferProof` menerima `mediaType: 'image/jpeg'|'image/png'|'image/webp'` (lihat `admin-agent/index.ts`). `mt` di atas sudah menyempit ke tiga nilai itu.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `npm test -- handle`
Expected: PASS (3 tes).

- [ ] **Step 5: Commit** *(opsional)*

```bash
git add agents/whatsapp-agent/handle.ts agents/whatsapp-agent/handle.test.ts
git commit -m "feat(wa): pipeline inti per pesan (dedup, intent, dispatch)"
```

---

## Task 9: Ramping-kan `index.ts` (pakai parse + handle)

**Files:**
- Modify: `agents/whatsapp-agent/index.ts`

- [ ] **Step 1: Ganti bagian pesan-masuk di `index.ts`**

Hapus dari `index.ts`: `interface IncomingMessage`, fungsi `parseMessages`, `handleWebhook`,
`dispatch`, `handleGeneral`, `handleTransfer`, `handleMaintenance` (semua pindah ke `parse.ts`/`handle.ts`).
Hapus import yang tak lagi dipakai (`chat`, `sendText`, `getMemory`, `routeMessage`,
`handleTransferProof`, `handleComplaint`, `downloadMedia`, `buildWhatsappSystemPrompt`).
Tambahkan import baru & `handleWebhook` tipis:

```ts
// (bagian atas) ganti import terkait pesan dengan:
import { parseMessages } from './parse.js'
import { handleIncoming } from './handle.js'
import { createLogger } from '../../core/logger.js'
import { config } from '../../core/config.js'

// ... (biarkan: app, express.json, /assets, /webhook GET, /events, /tasks/*, /health, /dashboard) ...

// POST /webhook tetap balas 200 cepat:
app.post('/webhook', async (req: Request, res: Response) => {
  res.sendStatus(200)
  try {
    for (const msg of parseMessages(req.body)) {
      log.info(`Pesan masuk dari ${msg.from}: "${msg.text}"${msg.hasImage ? ' [+foto]' : ''} (${msg.kind})`)
      await handleIncoming(msg)
    }
  } catch (e) {
    log.error('Error memproses webhook', e)
  }
})
```

> Pertahankan semua endpoint task (`/tasks/billing-reminder`, dst), `/events`, `/dashboard`,
> `/webhook` GET, dan `app.listen`. Hanya logika pesan-masuk yang dipindah.
> Perbarui juga komentar header file (hapus klaim "Fase 1 placeholder" yang sudah usang).

- [ ] **Step 2: Cek tipe**

Run: `npm run typecheck`
Expected: tidak ada error (semua import terpakai, tak ada simbol hilang).

- [ ] **Step 3: Jalankan seluruh test**

Run: `npm test`
Expected: semua hijau (dedup, kos-info, messenger, router, parse, personality, billing-answer, handle, + test lama transfer-match & complaint).

- [ ] **Step 4: Smoke test DRY_RUN (manual, opsional tapi disarankan)**

Run (terminal terpisah): `npm run dev`
Lalu kirim pesan tes:
```bash
curl -s -X POST http://localhost:3000/webhook -H 'Content-Type: application/json' \
  -d '{"entry":[{"changes":[{"value":{"messages":[{"id":"wamid.t1","from":"628120001111","type":"text","text":{"body":"wifi passwordnya apa kak?"}}]}}]}]}'
# kirim ulang id sama → harus diabaikan (cek log "Pesan dobel diabaikan")
curl -s -X POST http://localhost:3000/webhook -H 'Content-Type: application/json' \
  -d '{"entry":[{"changes":[{"value":{"messages":[{"id":"wamid.t1","from":"628120001111","type":"text","text":{"body":"wifi passwordnya apa kak?"}}]}}]}]}'
```
Expected di log: pesan pertama diproses (klasifikasi → tanya_umum → balasan memuat password dari kos-info.json di mode DRY_RUN); pesan kedua "Pesan dobel diabaikan".

- [ ] **Step 5: Commit** *(opsional)*

```bash
git add agents/whatsapp-agent/index.ts
git commit -m "refactor(wa): index.ts tipis — pakai parse.ts + handle.ts"
```

---

## Self-Review (sudah dijalankan penulis plan)

- **Spec coverage:** akurasi (Task 2,6,7) · paham maksud (Task 4) · manusiawi/personal (Task 3,6,8) · tahan banting/dedup/tipe pesan/error (Task 1,5,8). Semua §spec tercakup.
- **Placeholder:** tidak ada TODO/TBD; tiap step ada kode lengkap.
- **Konsistensi tipe:** `IncomingMessage` (parse.ts) dipakai handle.ts & index.ts; `Intent` (router.ts) dipakai handle.ts; `markSeen`/`markReadAndTyping`/`answerTagihan`/`classifyIntent`/`kosInfoToPrompt`/`loadKosInfo`/`buildWhatsappSystemPrompt(ctx)` nama & signature konsisten lintas task.
- **Catatan:** `stripFence` diduplikasi (sudah ada pola serupa di repo) — DRY-kan di fase berikutnya, bukan sekarang (hindari scope creep).
