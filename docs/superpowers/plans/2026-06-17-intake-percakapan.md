# Intake Percakapan Manusiawi — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ubah WhatsApp Agent agar menggabungkan pesan beruntun, mengulik secukupnya sampai masalah jelas, lalu membalas sekali dengan jeda manusiawi — dan hanya lapor owner saat kesimpulan sudah jelas.

**Architecture:** Orkestrator intake terpisah (`intake.ts`) di atas handler domain. Transport (`whatsapp-baileys.ts`) hanya menambah listener kontak; `handle.ts` memutuskan buffer vs bypass; `conversation-buffer.ts` men-debounce bubble; `reply-scheduler.ts` menunda kirim; handler domain dipakai hanya untuk efek samping (catat + notif owner).

**Tech Stack:** TypeScript ESM, tsx, vitest (fake timers), Zod, Baileys, Gemini (`core/llm-client.ts`).

**Spec:** `docs/superpowers/specs/2026-06-17-intake-percakapan-design.md`

> **Catatan git:** Folder ini BUKAN git repo. Tiap task diakhiri **Checkpoint** (`npm run typecheck && npm test`) sebagai ganti commit. Opsional: `git init` dulu kalau ingin commit per task.
>
> **Konvensi impor:** ESM — impor file lokal pakai ekstensi `.js` (mis. `./config.js`) walau filenya `.ts`.

---

## File Structure

Baru:
- `core/contacts.ts` — map kontak (id/lid/phone → nama address-book) + `parseKamar`.
- `core/conversation-buffer.ts` — debounce per-`from`, gabung bubble.
- `core/reply-scheduler.ts` — jeda kirim + typing + cancel.
- `agents/whatsapp-agent/intake.ts` — orkestrator hybrid + state percakapan.
- Test berdampingan untuk masing-masing.

Diubah:
- `core/config.ts` — var timing + helper `delaysDisabled()`.
- `core/messenger.ts` — `sendTyping(to)`.
- `agents/maintenance-agent/index.ts` — `handleComplaint` menerima kesimpulan jadi.
- `agents/whatsapp-agent/personality.ts` — turunkan persona.
- `agents/whatsapp-agent/handle.ts` — tipis: buffer untuk teks, bypass non-teks/manager, balas via scheduler.
- `core/whatsapp-baileys.ts` — listener kontak.

---

## Task 1: Config timing + helper delaysDisabled

**Files:**
- Modify: `core/config.ts`
- Test: `core/config.test.ts` (buat bila belum ada)

- [ ] **Step 1: Write the failing test**

```ts
// core/config.test.ts
import { describe, it, expect } from 'vitest'
import { config, delaysDisabled } from './config.js'

describe('config.intake', () => {
  it('punya default timing yang masuk akal', () => {
    expect(config.intake.quietMs).toBe(12000)
    expect(config.intake.replyDelayMinMs).toBe(30000)
    expect(config.intake.replyDelayMaxMs).toBe(60000)
    expect(config.intake.maxProbes).toBe(2)
  })

  it('delaysDisabled true saat dryRun', () => {
    // dryRun default true di test → jeda dimatikan
    expect(delaysDisabled()).toBe(true)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run core/config.test.ts`
Expected: FAIL — `config.intake` undefined / `delaysDisabled` is not a function.

- [ ] **Step 3: Implement**

Di `core/config.ts`, tambah blok `intake` di dalam objek `config` (setelah `dryRun`):

```ts
  // Intake percakapan (debounce + jeda manusiawi)
  intake: {
    quietMs: Number(req('INTAKE_QUIET_MS') || '12000'),
    replyDelayMinMs: Number(req('REPLY_DELAY_MIN_MS') || '30000'),
    replyDelayMaxMs: Number(req('REPLY_DELAY_MAX_MS') || '60000'),
    maxProbes: Number(req('INTAKE_MAX_PROBES') || '2'),
  },
```

Lalu, setelah deklarasi `export const config`, tambah helper:

```ts
/** Jeda/timer dimatikan di mode dev (DRY_RUN) atau saat test, supaya cepat. */
export function delaysDisabled(): boolean {
  return config.dryRun || process.env.NODE_ENV === 'test'
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run core/config.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Checkpoint**

Run: `npm run typecheck && npx vitest run core/config.test.ts`
Expected: typecheck bersih, test hijau.

---

## Task 2: core/contacts.ts — nama kontak + parseKamar

**Files:**
- Create: `core/contacts.ts`
- Test: `core/contacts.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// core/contacts.test.ts
import { describe, it, expect, beforeEach } from 'vitest'
import { parseKamar, rememberContact, contactName, _resetContacts } from './contacts.js'

describe('parseKamar', () => {
  it('ambil token kamar di depan', () => {
    expect(parseKamar('B2 Heni')).toBe('B2')
    expect(parseKamar('23 Raffles')).toBe('23')
    expect(parseKamar('A12 Budi')).toBe('A12')
  })
  it('fallback token kamar di belakang', () => {
    expect(parseKamar('RafflesKos 23')).toBe('23')
  })
  it('null kalau tak ada token kamar', () => {
    expect(parseKamar('Heni')).toBeNull()
    expect(parseKamar('Pak RT')).toBeNull()
    expect(parseKamar(undefined)).toBeNull()
  })
})

describe('contacts map', () => {
  beforeEach(() => _resetContacts())
  it('lookup nama via lid maupun nomor', () => {
    rememberContact({ id: '132@lid', lid: '132@lid', phoneNumber: '628111@s.whatsapp.net', name: 'B2 Heni' })
    expect(contactName('132')).toBe('B2 Heni')
    expect(contactName('628111')).toBe('B2 Heni')
    expect(contactName('132@lid')).toBe('B2 Heni')
  })
  it('abaikan kontak tanpa name (pushName tidak dipakai)', () => {
    rememberContact({ id: '999@s.whatsapp.net', notify: 'Orang Asing' } as any)
    expect(contactName('999')).toBeUndefined()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run core/contacts.test.ts`
Expected: FAIL — module `./contacts.js` tidak ada.

- [ ] **Step 3: Implement**

```ts
// core/contacts.ts
/**
 * Map kontak dari sinkronisasi Baileys: id/lid/nomor → nama yang DISIMPAN owner
 * di address book (Contact.name), mis. "B2 Heni". Dipakai untuk menebak kamar.
 * `notify` (pushName yang diset penghuni sendiri) sengaja TIDAK dipakai — tak andal.
 */
type RawContact = { id?: string; lid?: string; phoneNumber?: string; name?: string; notify?: string }

const byKey = new Map<string, string>() // localpart → name

function localPart(jidOrNumber: string | undefined): string | null {
  if (!jidOrNumber) return null
  const lp = jidOrNumber.split('@')[0].trim()
  return lp || null
}

export function rememberContact(c: RawContact): void {
  if (!c.name) return // hanya simpan nama address-book
  for (const k of [c.id, c.lid, c.phoneNumber]) {
    const lp = localPart(k)
    if (lp) byKey.set(lp, c.name)
  }
}

export function contactName(from: string): string | undefined {
  const lp = localPart(from)
  return lp ? byKey.get(lp) : undefined
}

/** Ambil kamar dari nama kontak: token di depan ("B2 Heni"→B2) atau di belakang ("Raffles 23"→23). */
export function parseKamar(nama: string | undefined): string | null {
  if (!nama) return null
  const depan = nama.match(/^\s*([A-Za-z]?\d{1,3}[A-Za-z]?)\b/)
  if (depan) return depan[1].toUpperCase()
  const belakang = nama.match(/\b(\d{1,3}[A-Za-z]?)\s*$/)
  if (belakang) return belakang[1].toUpperCase()
  return null
}

/** Khusus test. */
export function _resetContacts(): void {
  byKey.clear()
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run core/contacts.test.ts`
Expected: PASS.

- [ ] **Step 5: Checkpoint**

Run: `npm run typecheck && npx vitest run core/contacts.test.ts`

---

## Task 3: core/conversation-buffer.ts — debounce + gabung bubble

**Files:**
- Create: `core/conversation-buffer.ts`
- Test: `core/conversation-buffer.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// core/conversation-buffer.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createBuffer } from './conversation-buffer.js'

describe('conversation buffer', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('gabung bubble beruntun jadi satu flush', async () => {
    const flushed: any[] = []
    const buf = createBuffer({ quietMs: 12000, onFlush: (b) => { flushed.push(b) } })
    buf.push('628', 'Mlem koh', 'id1')
    vi.advanceTimersByTime(5000)
    buf.push('628', 'Ac aku tolong', 'id2')
    vi.advanceTimersByTime(5000)
    buf.push('628', 'capek komplen', 'id3')
    expect(flushed).toHaveLength(0) // belum hening
    await vi.advanceTimersByTimeAsync(12000)
    expect(flushed).toHaveLength(1)
    expect(flushed[0]).toEqual({ from: '628', text: 'Mlem koh\nAc aku tolong\ncapek komplen', lastId: 'id3' })
  })

  it('bubble setelah window → flush kedua', async () => {
    const flushed: any[] = []
    const buf = createBuffer({ quietMs: 12000, onFlush: (b) => { flushed.push(b) } })
    buf.push('628', 'satu', 'a')
    await vi.advanceTimersByTimeAsync(12000)
    buf.push('628', 'dua', 'b')
    await vi.advanceTimersByTimeAsync(12000)
    expect(flushed.map((f) => f.text)).toEqual(['satu', 'dua'])
  })

  it('percakapan beda from tidak tercampur', async () => {
    const flushed: any[] = []
    const buf = createBuffer({ quietMs: 12000, onFlush: (b) => { flushed.push(b) } })
    buf.push('A', 'halo', '1')
    buf.push('B', 'hai', '2')
    await vi.advanceTimersByTimeAsync(12000)
    expect(flushed).toHaveLength(2)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run core/conversation-buffer.test.ts`
Expected: FAIL — module tidak ada.

- [ ] **Step 3: Implement**

```ts
// core/conversation-buffer.ts
/**
 * Debounce pesan teks per-penghuni. Pesan beruntun ditampung, timer "jendela diam"
 * di-reset tiap bubble baru. Saat hening, semua bubble digabung jadi satu konteks lalu
 * diserahkan ke onFlush. Ini yang menjamin bot TIDAK membalas per-bubble.
 */
export interface FlushBatch {
  from: string
  text: string
  lastId: string
}

interface Entry {
  bubbles: string[]
  lastId: string
  timer: ReturnType<typeof setTimeout>
}

export interface Buffer {
  push(from: string, text: string, id: string): void
  clear(from: string): void
}

export function createBuffer(opts: {
  quietMs: number
  onFlush: (batch: FlushBatch) => void | Promise<void>
}): Buffer {
  const entries = new Map<string, Entry>()

  function schedule(from: string): void {
    const e = entries.get(from)
    if (!e) return
    clearTimeout(e.timer)
    e.timer = setTimeout(() => {
      entries.delete(from)
      void opts.onFlush({ from, text: e.bubbles.join('\n'), lastId: e.lastId })
    }, opts.quietMs)
  }

  return {
    push(from, text, id) {
      let e = entries.get(from)
      if (!e) {
        e = { bubbles: [], lastId: id, timer: setTimeout(() => {}, 0) }
        clearTimeout(e.timer)
        entries.set(from, e)
      }
      e.bubbles.push(text)
      e.lastId = id
      schedule(from)
    },
    clear(from) {
      const e = entries.get(from)
      if (e) {
        clearTimeout(e.timer)
        entries.delete(from)
      }
    },
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run core/conversation-buffer.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Checkpoint**

Run: `npm run typecheck && npx vitest run core/conversation-buffer.test.ts`

---

## Task 4: reply-scheduler + messenger.sendTyping — jeda kirim

**Files:**
- Modify: `core/messenger.ts`
- Create: `core/reply-scheduler.ts`
- Test: `core/reply-scheduler.test.ts`

- [ ] **Step 1: Tambah sendTyping di messenger.ts**

Setelah fungsi `markReadAndTyping`, tambah:

```ts
/** Tampilkan indikator "mengetik…" ke `to` (best-effort, dilewati saat DRY_RUN). */
export async function sendTyping(to: string): Promise<void> {
  if (config.dryRun) return
  try {
    await getSock().sendPresenceUpdate('composing', jidFor(normalizePhone(to)))
  } catch (e) {
    log.warn('Gagal kirim typing (diabaikan)', e)
  }
}
```

- [ ] **Step 2: Write the failing test**

```ts
// core/reply-scheduler.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const sent: Array<{ to: string; text: string }> = []
vi.mock('./messenger.js', () => ({
  sendText: vi.fn(async (to: string, text: string) => { sent.push({ to, text }) }),
  sendTyping: vi.fn(async () => {}),
}))
// Paksa jeda AKTIF di test (default delaysDisabled=true)
vi.mock('./config.js', () => ({
  config: { dryRun: false, intake: { replyDelayMinMs: 30000, replyDelayMaxMs: 30000 } },
  delaysDisabled: () => false,
}))

import { scheduleReply, cancelReply } from './reply-scheduler.js'

describe('reply-scheduler', () => {
  beforeEach(() => { sent.length = 0; vi.useFakeTimers() })
  afterEach(() => vi.useRealTimers())

  it('mengirim setelah jeda', async () => {
    scheduleReply('628', 'halo')
    expect(sent).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(30000)
    expect(sent).toEqual([{ to: '628', text: 'halo' }])
  })

  it('cancelReply membatalkan kirim', async () => {
    scheduleReply('628', 'halo')
    expect(cancelReply('628')).toBe(true)
    await vi.advanceTimersByTimeAsync(30000)
    expect(sent).toHaveLength(0)
  })
})
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run core/reply-scheduler.test.ts`
Expected: FAIL — module tidak ada.

- [ ] **Step 4: Implement**

```ts
// core/reply-scheduler.ts
/**
 * Menjadwalkan balasan ke penghuni dengan jeda manusiawi (anti-ban). "Mengetik" muncul
 * di ~6 dtk terakhir. Bubble baru saat menunggu → cancelReply lalu evaluasi ulang.
 * Saat delaysDisabled (DRY_RUN/test cepat) → kirim langsung tanpa jeda.
 */
import { config, delaysDisabled } from './config.js'
import { sendText, sendTyping } from './messenger.js'
import { createLogger } from './logger.js'

const log = createLogger('ReplyScheduler')

interface Pending {
  cancelled: boolean
  timer: ReturnType<typeof setTimeout>
  typing?: ReturnType<typeof setTimeout>
}
const pending = new Map<string, Pending>()

function randBetween(min: number, max: number): number {
  return Math.floor(min + Math.random() * Math.max(0, max - min))
}

export function cancelReply(to: string): boolean {
  const p = pending.get(to)
  if (!p) return false
  p.cancelled = true
  clearTimeout(p.timer)
  if (p.typing) clearTimeout(p.typing)
  pending.delete(to)
  return true
}

export function scheduleReply(to: string, text: string): void {
  cancelReply(to)
  if (delaysDisabled()) {
    void sendText(to, text)
    return
  }
  const delay = randBetween(config.intake.replyDelayMinMs, config.intake.replyDelayMaxMs)
  const entry: Pending = { cancelled: false, timer: setTimeout(() => {}, 0) }
  clearTimeout(entry.timer)
  entry.timer = setTimeout(async () => {
    pending.delete(to)
    if (entry.cancelled) return
    try {
      await sendText(to, text)
    } catch (e) {
      log.warn(`Gagal kirim balasan terjadwal → ${to}`, e)
    }
  }, delay)
  const lead = Math.min(6000, delay)
  entry.typing = setTimeout(() => {
    if (!entry.cancelled) void sendTyping(to)
  }, delay - lead)
  pending.set(to, entry)
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run core/reply-scheduler.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 6: Checkpoint**

Run: `npm run typecheck && npx vitest run core/reply-scheduler.test.ts`

---

## Task 5: Refactor handleComplaint — terima kesimpulan jadi

**Files:**
- Modify: `agents/maintenance-agent/index.ts`
- Test: `agents/maintenance-agent/complaint.test.ts` (tambah kasus)

Tujuan: `handleComplaint` tidak lagi mengklasifikasi ulang; ia menerima kesimpulan yang sudah
dibuat intake, membuat record, dan notif owner sekali. Notif "cek manual" hanya saat gagal DB.

- [ ] **Step 1: Write the failing test**

Tambah di `agents/maintenance-agent/complaint.test.ts`:

```ts
import { describe, it, expect, vi } from 'vitest'

const notify = vi.fn(async () => {})
vi.mock('../../core/messenger.js', () => ({ notifyManager: notify }))
const added: any[] = []
vi.mock('../../core/db.js', () => ({
  findPenghuniByPhone: vi.fn(async () => ({ nama: 'Heni', kamar: 'B2', property_id: 'p1' })),
  getDefaultProperty: vi.fn(async () => ({ id: 'p1' })),
  addMaintenance: vi.fn(async (m: any) => { added.push(m); return 'mt1' }),
}))
vi.mock('../../core/firebase.js', () => ({ writeLog: vi.fn(async () => {}) }))

import { handleComplaint } from './index.js'

describe('handleComplaint (kesimpulan jadi)', () => {
  it('buat record + notif owner sekali tanpa klasifikasi ulang', async () => {
    notify.mockClear(); added.length = 0
    const res = await handleComplaint({
      phone: '628', kamar: 'B2', ringkasan: 'AC tidak dingin ~2 hari', kategori: 'berat',
    })
    expect(res?.kamar).toBe('B2')
    expect(added).toHaveLength(1)
    expect(added[0].deskripsi).toBe('AC tidak dingin ~2 hari')
    expect(notify).toHaveBeenCalledTimes(1)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run agents/maintenance-agent/complaint.test.ts`
Expected: FAIL — `handleComplaint` masih signature lama (`{ phone, text }`).

- [ ] **Step 3: Implement**

Ganti isi `handleComplaint` di `agents/maintenance-agent/index.ts`:

```ts
export async function handleComplaint(opts: {
  phone: string
  kamar: string | null
  ringkasan: string
  kategori: 'ringan' | 'berat'
  perluKonfirmasi?: boolean
}): Promise<ComplaintResult | null> {
  const { phone, ringkasan, kategori, perluKonfirmasi } = opts
  try {
    emitActivity('maintenance', `Mencatat keluhan dari ${maskPhone(phone)}`, { detail: ringkasan })
    const penghuni = await findPenghuniByPhone(phone).catch(() => null)
    const kamar = opts.kamar ?? penghuni?.kamar ?? '?'
    const propertyId = penghuni?.property_id ?? (await getDefaultProperty())?.id ?? ''
    const prioritas = prioritasOf(kategori)
    const tgl = today()

    const id = await addMaintenance({
      kamar, deskripsi: ringkasan, status: 'open', prioritas, tgl,
      property_id: propertyId,
      catatan: `Dilaporkan via WA ${phone}${penghuni ? ` (${penghuni.nama})` : ''}${perluKonfirmasi ? ' [perlu konfirmasi]' : ''}`,
    })

    await writeLog(
      `Keluhan ${kategori} kamar ${kamar}: ${ringkasan} [via Maintenance AI]`,
      kategori === 'berat' ? 'red' : 'amber', propertyId,
    )

    const ikon = kategori === 'berat' ? '🔴' : '🟡'
    await notifyManager(
      `${ikon} *Laporan Maintenance* (${kategori}, prioritas ${prioritas})\n` +
        `Kamar: ${kamar}${penghuni ? ` (${penghuni.nama})` : ''}\n` +
        `Masalah: ${ringkasan}\n` +
        (perluKonfirmasi ? `⚠️ Detail belum 100% pasti, mohon dicek.\n` : '') +
        `Dicatat: ${tgl}\nDari WA: ${phone}`,
    ).catch(() => {})

    log.info(`Keluhan dicatat (${id}) kamar ${kamar} — ${kategori}`)
    emitActivity('maintenance', `Keluhan kamar ${kamar} dicatat (${kategori})`, {
      detail: ringkasan, level: kategori === 'berat' ? 'warn' : 'success',
    })
    return { id, kamar, masalah: ringkasan, kategori }
  } catch (e) {
    log.error('Gagal proses keluhan', e)
    await notifyManager(
      `⚠️ Ada keluhan dari ${phone} (${ringkasan}) tapi sistem gagal mencatatnya. Tolong cek manual.`,
    ).catch(() => {})
    return null
  }
}
```

Hapus impor `classifyComplaint` dari file ini bila tak terpakai lagi (biarkan `prioritasOf`).
`classifyComplaint`/`heuristicClassify` tetap ada di `complaint-handler.ts` sebagai fallback intake (Task 6).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run agents/maintenance-agent/complaint.test.ts`
Expected: PASS. (Kalau ada test lama yang memanggil `handleComplaint({phone,text})`, sesuaikan ke signature baru — itu memang berubah.)

- [ ] **Step 5: Checkpoint**

Run: `npm run typecheck && npx vitest run agents/maintenance-agent/`

---

## Task 6: intake.ts — orkestrator hybrid

**Files:**
- Create: `agents/whatsapp-agent/intake.ts`
- Test: `agents/whatsapp-agent/intake.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// agents/whatsapp-agent/intake.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const chat = vi.fn()
vi.mock('../../core/llm-client.js', () => ({ chat: (...a: any[]) => chat(...a) }))
vi.mock('../../core/contacts.js', () => ({ contactName: vi.fn(() => 'B2 Heni'), parseKamar: (n: string) => (n?.startsWith('B2') ? 'B2' : null) }))
vi.mock('../../core/db.js', () => ({ findPenghuniByPhone: vi.fn(async () => null) }))

import { resolveIdentity, runIntake } from './intake.js'

beforeEach(() => chat.mockReset())

describe('resolveIdentity', () => {
  it('kamar dari nama kontak', async () => {
    const id = await resolveIdentity('628')
    expect(id.kamar).toBe('B2')
    expect(id.nama).toBe('B2 Heni')
  })
})

describe('runIntake guardrail', () => {
  it('paksa cukup=true setelah maxProbes', async () => {
    chat.mockResolvedValue(JSON.stringify({ cukup: false, balasan_penghuni: 'kamar mana?', butuh_owner: false, kesimpulan: null }))
    const d = await runIntake({
      from: '628', text: 'AC rusak', history: [],
      identity: { kamar: 'B2', nama: 'Heni', penghuni: null }, probeCount: 2, intent: 'keluhan',
    })
    expect(d.cukup).toBe(true) // dipaksa karena probeCount >= maxProbes(2)
    expect(d.kesimpulan?.tipe).toBe('keluhan')
  })

  it('teruskan keputusan LLM saat belum mentok', async () => {
    chat.mockResolvedValue(JSON.stringify({
      cukup: true, balasan_penghuni: 'Siap, AC kamar B2 ya.', butuh_owner: true,
      kesimpulan: { tipe: 'keluhan', kamar: 'B2', ringkasan: 'AC tidak dingin', kategori: 'berat' },
    }))
    const d = await runIntake({
      from: '628', text: 'AC kamar B2 tidak dingin', history: [],
      identity: { kamar: 'B2', nama: 'Heni', penghuni: null }, probeCount: 0, intent: 'keluhan',
    })
    expect(d.cukup).toBe(true)
    expect(d.kesimpulan?.kategori).toBe('berat')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run agents/whatsapp-agent/intake.test.ts`
Expected: FAIL — module tidak ada.

- [ ] **Step 3: Implement**

```ts
// agents/whatsapp-agent/intake.ts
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
    'Tugas: pahami maksud penghuni dari SELURUH pesan, ngulik SECUKUPNYA (jangan bertele-tele),',
    'sampai masalah/permintaan jelas. Kalau info penting kurang, ajukan SATU pertanyaan paling penting.',
    'Kalau kamar belum diketahui dan tak bisa disimpulkan, tanyakan kamarnya lebih dulu.',
    forceConclude ? 'PENTING: jangan bertanya lagi; simpulkan dari info yang ada sekarang (cukup=true).' : '',
    tahuKamar,
    `Dugaan tipe kebutuhan: ${intent}.`,
    'Info kos (untuk menjawab pertanyaan umum):', kosInfo,
    'Balas HANYA JSON valid tanpa markdown dengan bentuk:',
    '{"cukup": boolean, "balasan_penghuni": string, "butuh_owner": boolean,',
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
  if (input.intent === 'keluhan') {
    return {
      cukup: true,
      balasan_penghuni: `Oke kak${input.identity.kamar ? `, kamar ${input.identity.kamar}` : ''}, aku teruskan ke teknisi ya.`,
      butuh_owner: true,
      kesimpulan: { tipe: 'keluhan', kamar: input.identity.kamar, ringkasan: input.text.slice(0, 160), kategori: 'ringan' },
    }
  }
  return {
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
  const history = mem.history.map((h) => ({ role: h.role, content: h.text }))
  const intent = await classifyIntent({ text, hasImage: false })
  await appendTurn(from, 'user', text)

  const probeCount = probeState.get(from) ?? 0
  const decision = await runIntake({ from, text, history, identity, probeCount, intent })

  if (!decision.cukup) {
    probeState.set(from, probeCount + 1)
    scheduleReply(from, decision.balasan_penghuni)
    await appendTurn(from, 'assistant', decision.balasan_penghuni)
    emitActivity('whatsapp', `Mengulik ${maskPhone(from)} (pertanyaan ${probeCount + 1})`, { detail: decision.balasan_penghuni })
    return
  }

  // cukup → efek samping lalu balas penutup (sekali)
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
      balasan = await answerTagihan(identity.penghuni) // jawaban otoritatif dari data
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run agents/whatsapp-agent/intake.test.ts`
Expected: PASS.

- [ ] **Step 5: Checkpoint**

Run: `npm run typecheck && npx vitest run agents/whatsapp-agent/intake.test.ts`

---

## Task 7: Turunkan persona (jangan lebay)

**Files:**
- Modify: `agents/whatsapp-agent/personality.ts`
- Test: `agents/whatsapp-agent/personality.test.ts`

- [ ] **Step 1: Lihat test lama**

Run: `npx vitest run agents/whatsapp-agent/personality.test.ts`
Catat ekspektasi yang ada (mis. menyebut nama kos / kamar). Pertahankan ekspektasi itu.

- [ ] **Step 2: Update prompt persona**

Di `agents/whatsapp-agent/personality.ts`, pada string sistem, ganti instruksi gaya menjadi
ringkas & tidak lebay. Tambahkan baris berikut (sesuaikan dengan struktur file):

```ts
// Gaya bahasa: ramah, natural, SECUKUPNYA. Emoji maksimal satu per pesan, sering tanpa emoji.
// Hindari drama ("Aduh, maaf banget ya kak 🙏🙏"). Langsung membantu, kalimat pendek.
```

Jika ada contoh balasan empati lama yang sangat dramatis, ringkas. Pastikan test lama tetap hijau;
kalau test lama mengunci frasa lebay, perbarui ekspektasinya agar mencerminkan gaya baru.

- [ ] **Step 3: Run test**

Run: `npx vitest run agents/whatsapp-agent/personality.test.ts`
Expected: PASS.

- [ ] **Step 4: Checkpoint**

Run: `npm run typecheck && npx vitest run agents/whatsapp-agent/`

---

## Task 8: Wiring — kontak di transport, buffer di handle.ts

**Files:**
- Modify: `core/whatsapp-baileys.ts`
- Modify: `agents/whatsapp-agent/handle.ts`
- Test: `agents/whatsapp-agent/handle.test.ts` (sesuaikan)

- [ ] **Step 1: Listener kontak di whatsapp-baileys.ts**

Tambah impor: `import { rememberContact } from './contacts.js'`. Di dalam `startWhatsApp`, setelah
`sock.ev.on('creds.update', saveCreds)`, daftarkan:

```ts
  sock.ev.on('contacts.upsert', (cs) => cs.forEach((c) => rememberContact(c as any)))
  sock.ev.on('contacts.update', (cs) => cs.forEach((c) => rememberContact(c as any)))
  sock.ev.on('messaging-history.set', ({ contacts }) => contacts?.forEach((c) => rememberContact(c as any)))
```

(Transport tidak berubah selain ini; pesan tetap diserahkan ke `onMessage` = `handleIncoming`.)

- [ ] **Step 2: handle.ts jadi tipis (buffer untuk teks, bypass selain itu)**

Di `agents/whatsapp-agent/handle.ts`:
- Tambah impor:
  ```ts
  import { createBuffer } from '../../core/conversation-buffer.js'
  import { scheduleReply } from '../../core/reply-scheduler.js'
  import { config } from '../../core/config.js'
  import { handleFlush } from './intake.js'
  ```
- Buat buffer modul-level:
  ```ts
  const buffer = createBuffer({ quietMs: config.intake.quietMs, onFlush: handleFlush })
  ```
- Ubah `handleIncoming` agar:
  1. tetap `markSeen` (dedup per id),
  2. `markReadAndTyping(msg.id)` tetap,
  3. cek `handleManagerMessage` (manager bypass buffer & jeda),
  4. kalau `msg.kind === 'text'` → `buffer.push(msg.from, msg.text, msg.id)` lalu `return`,
  5. selain itu (image/unsupported) → alur sekarang TAPI ganti tiap `sendText(msg.from, x)`
     menjadi `scheduleReply(msg.from, x)`.

```ts
export async function handleIncoming(msg: IncomingMessage): Promise<void> {
  if (!markSeen(msg.id)) {
    log.info(`Pesan dobel diabaikan (id=${msg.id})`)
    return
  }
  await markReadAndTyping(msg.id)

  if (msg.kind === 'text' && (await handleManagerMessage(msg.from, msg.text))) {
    emitActivity('followup', `Perintah manager: "${msg.text}"`)
    return
  }

  // Teks penghuni → buffer (gabung bubble beruntun, balas sekali via intake).
  if (msg.kind === 'text') {
    buffer.push(msg.from, msg.text, msg.id)
    return
  }

  // Non-teks: foto bukti transfer (bypass debounce, tetap pakai jeda kirim).
  if (msg.kind !== 'image') {
    const reply = UNSUPPORTED[msg.kind] ?? UNSUPPORTED.unknown
    scheduleReply(msg.from, reply)
    await appendTurn(msg.from, 'assistant', reply, 'wa')
    return
  }
  await handleTransfer(msg)
}
```

- Di `handleTransfer`/`askForProof`/`handleMaintenance`/`handleGeneral` yang masih dipakai untuk
  jalur non-teks, ganti `await sendText(msg.from, x)` → `scheduleReply(msg.from, x)` (kirimnya
  fire-and-forget; pertahankan `appendTurn` setelahnya). `handleMaintenance`/`handleGeneral`/
  `dispatch`/`classifyIntent` untuk jalur TEKS tidak dipakai lagi (digantikan intake) — boleh
  dihapus jika tidak ada pemanggil tersisa, atau dibiarkan untuk dipakai handleTransfer (askForProof).

> Catatan: `handleTransfer` memanggil `handleTransferProof` (admin) seperti sebelumnya; hanya
> balasan ke penghuni yang lewat `scheduleReply`.

- [ ] **Step 3: Sesuaikan handle.test.ts**

Test lama mengasumsikan balasan langsung lewat `sendText`. Karena teks kini lewat buffer (async,
timer), arahkan test:
- Untuk jalur teks: mock `./intake.js` `handleFlush` dan pastikan `buffer.push`→flush memanggilnya
  (pakai `vi.useFakeTimers()` + `advanceTimersByTimeAsync(config.intake.quietMs)`).
- Untuk dedup & manager: tetap seperti semula.

```ts
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'
const handleFlush = vi.fn(async () => {})
vi.mock('./intake.js', () => ({ handleFlush: (...a: any[]) => handleFlush(...a) }))
// ...mock messenger/dedup/memory seperti test lama...
import { handleIncoming } from './handle.js'

describe('handleIncoming teks → buffer', () => {
  beforeEach(() => { vi.useFakeTimers(); handleFlush.mockClear() })
  afterEach(() => vi.useRealTimers())
  it('dua bubble teks digabung jadi satu flush', async () => {
    await handleIncoming({ id: '1', from: '628', text: 'halo', kind: 'text', hasImage: false })
    await handleIncoming({ id: '2', from: '628', text: 'kak AC rusak', kind: 'text', hasImage: false })
    await vi.advanceTimersByTimeAsync(12000)
    expect(handleFlush).toHaveBeenCalledTimes(1)
    expect(handleFlush.mock.calls[0][0].text).toBe('halo\nkak AC rusak')
  })
})
```

- [ ] **Step 4: Run tests**

Run: `npx vitest run agents/whatsapp-agent/handle.test.ts`
Expected: PASS.

- [ ] **Step 5: Checkpoint**

Run: `npm run typecheck && npm test`
Expected: seluruh suite hijau.

---

## Task 9: Verifikasi akhir & smoke manual

- [ ] **Step 1: Full check**

Run: `npm run typecheck && npm test`
Expected: typecheck bersih; semua test (lama + baru) hijau.

- [ ] **Step 2: Smoke manual (DRY_RUN dulu)**

Set `.env` `DRY_RUN=true`, `npm run dev`. Dari log pastikan:
- Kirim 3 bubble cepat → hanya SATU pemrosesan flush (bukan tiga).
- Kontak bernama "B2 ..." → identitas kamar terisi tanpa bertanya.
- Kontak tak dikenal → bot bertanya kamar (maks sesuai `INTAKE_MAX_PROBES`).
- Keluhan jelas → `handleComplaint` jalan sekali, owner dapat satu notifikasi rapi.

- [ ] **Step 3: Smoke live (opsional, hati-hati ban)**

Set `DRY_RUN=false`. Verifikasi jeda 30–60 dtk muncul (typing di akhir) dan balasan tiba sekali.

---

## Self-Review (sudah dijalankan saat penulisan)

- **Spec coverage:** debounce (T3), jeda+typing (T4), resolusi kamar contact→db→tanya (T2,T6),
  hybrid+guardrail maks 2 (T6), lapor owner saat cukup + refactor handleComplaint (T5,T6),
  persona (T7), wiring + bypass non-teks/manager (T8), config (T1). ✔
- **Placeholder scan:** tidak ada TBD/“handle edge cases” tanpa kode. ✔
- **Type consistency:** `IntakeDecision`/`Identity`/`handleComplaint({phone,kamar,ringkasan,kategori,perluKonfirmasi})`/
  `createBuffer({quietMs,onFlush})`/`scheduleReply(to,text)`/`cancelReply(to)` konsisten lintas task. ✔
