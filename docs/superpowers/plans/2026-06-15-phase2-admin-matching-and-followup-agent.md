# Phase 2 — Admin Smart-Matching, Followup Agent, & Cleanup — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bikin Admin Agent mencatat pembayaran sebagian + tahan duplikat, ubah Marketing Agent jadi Agent Pengingat Tindak-Lanjut keluhan (pengingat harian + ACC via WA/web), dan rapikan duplikasi `stripFence`.

**Architecture:** Logika murni (matchTransfer, digest, parser perintah) dipisah ke fungsi yang dites dengan vitest; efek samping (Firestore, WA) di orkestrator best-effort. Status keluhan = sumber kebenaran tunggal di koleksi `maintenance` (di-set lewat WA atau web app). Pengingat read-only kecuali saat ACC.

**Tech Stack:** Node.js + TypeScript (ESM, import pakai `.js`), vitest, Firebase Admin, WhatsApp Cloud API, Claude (sudah ada).

---

## ⚠️ Konstrain proyek (WAJIB dibaca dulu)
- **Folder BUKAN git repo.** Jangan jalankan `git`. Setiap langkah "Commit" di plan ini diganti **Checkpoint**: jalankan `npm run typecheck` + `npm test`, pastikan hijau, lalu lanjut.
- **ESM:** semua import modul lokal pakai sufiks `.js` (mis. `from './reminder.js'`).
- **DRY_RUN default true:** WA tidak benar-benar dikirim saat dev — itu normal, cukup cek log.
- **Firestore di-share dgn web app `../kosmanager`:** boleh menulis *data* (`status`, `jumlah_bayar`), **jangan ubah skema/tipe** di `core/types.ts` yang mencerminkan web app.
- Perintah test satu file: `npx vitest run <path>`. Seluruh suite: `npm test`. Typecheck: `npm run typecheck`.

## Peta file
| File | Aksi | Tanggung jawab |
|---|---|---|
| `agents/admin-agent/index.ts` | Modify | `matchTransfer` (+`auto_partial`), `mungkinDuplikat`, `handleTransferProof` (partial + kumulatif + idempotensi) |
| `agents/admin-agent/transfer-match.test.ts` | Modify | Test untuk partial + `mungkinDuplikat` |
| `core/db.ts` | Modify | `getAllMaintenance`, `setMaintenanceStatus` |
| `agents/followup-agent/reminder.ts` | Create | Fungsi murni: umur hari, filter+urut, build digest |
| `agents/followup-agent/reminder.test.ts` | Create | Test digest |
| `agents/followup-agent/commands.ts` | Create | `parseManagerCommand` (murni) |
| `agents/followup-agent/commands.test.ts` | Create | Test parser |
| `agents/followup-agent/index.ts` | Create | `sendFollowupReminder`, `handleManagerMessage` |
| `agents/followup-agent/cli.ts` | Create | Pemicu manual |
| `core/activity.ts` | Modify | Tambah `'followup'` ke `AgentName` |
| `agents/whatsapp-agent/handle.ts` | Modify | Alihkan pesan dari manager ke followup |
| `agents/whatsapp-agent/index.ts` | Modify | Endpoint `/tasks/complaint-followup` |
| `workflows/complaint-followup.json` | Create | Trigger n8n harian |
| `config/personalities.json` | Modify | Persona `marketing` → `followup` |
| `agents/marketing-agent/` | Delete | Tidak dipakai lagi (kos penuh) |
| `package.json` | Modify | Hapus devDependency `puppeteer` (tak terpakai) |
| `core/llm-json.ts` | Create | `stripFence` bersama |
| `agents/whatsapp-agent/router.ts` | Modify | Pakai `stripFence` dari core |
| `agents/admin-agent/transfer-verifier.ts` | Modify | Pakai `stripFence` dari core |
| `agents/maintenance-agent/complaint-handler.ts` | Modify | Pakai `stripFence` dari core, narrow `prioritasOf` |

---

# ITEM 1 — Admin: pembayaran sebagian + idempotensi

## Task 1: Perluas `matchTransfer` + `mungkinDuplikat`

**Files:**
- Modify: `agents/admin-agent/index.ts`
- Test: `agents/admin-agent/transfer-match.test.ts`

- [ ] **Step 1: Tambah test gagal** — tempel test berikut ke dalam `describe('matchTransfer', ...)` di `transfer-match.test.ts` (sebelum kurung tutup `})` baris terakhir), lalu tambah blok `describe` baru untuk `mungkinDuplikat` di bawahnya. Tambah juga import `mungkinDuplikat`.

Ubah baris import paling atas:
```ts
import { matchTransfer, mungkinDuplikat } from './index.js'
```

Tambah di dalam `describe('matchTransfer', ...)`:
```ts
  it('auto_partial saat nominal lebih kecil dari sisa tepat satu tagihan', () => {
    const r = matchTransfer(data({ nominal: 300000 }), [tagihan({ jumlah: 750000 })])
    expect(r.decision).toBe('auto_partial')
    expect(r.tagihan?.id).toBe('t1')
  })

  it('ambiguous saat pembayaran sebagian cocok ke >1 tagihan', () => {
    const r = matchTransfer(data({ nominal: 300000 }), [
      tagihan({ id: 'a', jumlah: 750000 }),
      tagihan({ id: 'b', jumlah: 800000 }),
    ])
    expect(r.decision).toBe('ambiguous')
  })

  it('ambiguous saat overpay (nominal lebih besar dari semua sisa)', () => {
    const r = matchTransfer(data({ nominal: 900000 }), [tagihan({ jumlah: 750000 })])
    expect(r.decision).toBe('ambiguous')
  })
```

Tambah blok baru setelah `describe('matchTransfer', ...)` selesai:
```ts
describe('mungkinDuplikat', () => {
  it('true saat tagihan sudah dibayar di tgl sama dgn nominal sama/lebih', () => {
    const t = tagihan({ jumlah_bayar: 300000, tgl: '2026-06-15' })
    expect(mungkinDuplikat(t, 300000, '2026-06-15')).toBe(true)
  })
  it('false saat tanggal beda', () => {
    const t = tagihan({ jumlah_bayar: 300000, tgl: '2026-06-14' })
    expect(mungkinDuplikat(t, 300000, '2026-06-15')).toBe(false)
  })
  it('false saat belum ada pembayaran cukup', () => {
    const t = tagihan({ jumlah_bayar: 0, tgl: '2026-06-15' })
    expect(mungkinDuplikat(t, 300000, '2026-06-15')).toBe(false)
  })
})
```

- [ ] **Step 2: Jalankan test, pastikan GAGAL**

Run: `npx vitest run agents/admin-agent/transfer-match.test.ts`
Expected: FAIL — `mungkinDuplikat` belum diekspor & `auto_partial` belum dikenali.

- [ ] **Step 3: Implementasi** — di `agents/admin-agent/index.ts`:

Ubah tipe `MatchResult.decision` (sekitar baris 33-37):
```ts
interface MatchResult {
  decision: 'auto_lunas' | 'auto_partial' | 'ambiguous' | 'not_bukti' | 'no_match'
  tagihan?: Tagihan
  reason: string
}
```

Ganti seluruh badan fungsi `matchTransfer` (baris 43-61) dengan:
```ts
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
  return t.tgl === tgl && (Number(t.jumlah_bayar) || 0) >= nominal
}
```

- [ ] **Step 4: Jalankan test, pastikan LULUS**

Run: `npx vitest run agents/admin-agent/transfer-match.test.ts`
Expected: PASS (semua test lama + baru).

- [ ] **Step 5: Checkpoint** — `npm run typecheck` (harus bersih).

---

## Task 2: Catat pembayaran (kumulatif + partial + idempotensi) di `handleTransferProof`

**Files:**
- Modify: `agents/admin-agent/index.ts`

Tidak ada unit test baru (fungsi ini I/O-heavy; perilaku murninya sudah dites di Task 1). Verifikasi via typecheck + suite penuh.

- [ ] **Step 1: Ganti blok keputusan** — di `handleTransferProof`, ganti blok `if (m.decision === 'auto_lunas' ...) { ... return }` (baris 104-128) dengan blok berikut. (Blok `not_bukti` dan blok eskalasi di bawahnya TETAP.)

```ts
    // Auto-catat: lunas penuh ATAU sebagian. Keduanya kumulatif & idempoten.
    if ((m.decision === 'auto_lunas' || m.decision === 'auto_partial') && m.tagihan && penghuni) {
      if (mungkinDuplikat(m.tagihan, data.nominal!, today())) {
        log.info(`Bukti duplikat untuk tagihan ${m.tagihan.id} — dilewati`)
        emitActivity('admin', 'Bukti transfer duplikat (sudah tercatat hari ini)', { level: 'info' })
        await sendText(
          phone,
          `Sip kak, pembayaran ini sudah tercatat di kami hari ini ya 🙏 Makasih!`,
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
```

- [ ] **Step 2: Checkpoint** — `npm run typecheck` (bersih) lalu `npm test` (semua hijau).
Expected: typecheck tanpa error; seluruh suite vitest PASS.

---

# ITEM 2 — Marketing → Agent Pengingat Tindak-Lanjut

## Task 3: Reader & writer maintenance di `core/db.ts`

**Files:**
- Modify: `core/db.ts`

`Maintenance` sudah di-import di baris 9. Tidak ada unit test (akses Firestore langsung; konsisten dgn helper db lain yang tak dites).

- [ ] **Step 1: Tambah fungsi** — sisipkan di bagian `// ---------- Maintenance ----------` (setelah `addMaintenance`):

```ts
/** Semua dokumen maintenance (untuk pengingat tindak-lanjut). */
export async function getAllMaintenance(): Promise<Maintenance[]> {
  return mapDocs<Maintenance>(await getDb().collection('maintenance').get())
}

/** Ubah status satu keluhan (data saja, bukan skema). Dipakai saat ACC. */
export async function setMaintenanceStatus(
  id: string,
  status: 'open' | 'in_progress' | 'selesai',
): Promise<void> {
  await getDb().collection('maintenance').doc(id).update({ status })
}
```

- [ ] **Step 2: Checkpoint** — `npm run typecheck` (bersih).

---

## Task 4: Logika digest pengingat (murni) + test

**Files:**
- Create: `agents/followup-agent/reminder.ts`
- Test: `agents/followup-agent/reminder.test.ts`

- [ ] **Step 1: Tulis test gagal** — `agents/followup-agent/reminder.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { umurHari, keluhanBelumSelesai, buildReminderDigest } from './reminder.js'
import type { Maintenance } from '../../core/types.js'

function m(over: Partial<Maintenance>): Maintenance {
  return {
    id: 'm1', kamar: '3', deskripsi: 'AC tidak dingin', status: 'open',
    prioritas: 'high', tgl: '2026-06-10', property_id: 'p1', ...over,
  }
}

describe('umurHari', () => {
  it('menghitung selisih hari dari tgl ke acuan', () => {
    expect(umurHari('2026-06-10', new Date('2026-06-15T08:00:00Z'))).toBe(5)
  })
  it('tidak pernah negatif', () => {
    expect(umurHari('2026-06-20', new Date('2026-06-15T08:00:00Z'))).toBe(0)
  })
})

describe('keluhanBelumSelesai', () => {
  it('hanya open/in_progress, urut prioritas lalu tertua', () => {
    const items = [
      m({ id: 'a', prioritas: 'low', tgl: '2026-06-01', status: 'open' }),
      m({ id: 'b', prioritas: 'high', tgl: '2026-06-12', status: 'in_progress' }),
      m({ id: 'c', prioritas: 'high', tgl: '2026-06-05', status: 'open' }),
      m({ id: 'd', prioritas: 'low', tgl: '2026-06-02', status: 'selesai' }),
    ]
    const out = keluhanBelumSelesai(items)
    expect(out.map((x) => x.id)).toEqual(['c', 'b', 'a'])
  })
})

describe('buildReminderDigest', () => {
  it('null saat tidak ada keluhan terbuka', () => {
    expect(buildReminderDigest([m({ status: 'selesai' })]).teks).toBeNull()
  })
  it('teks bernomor memuat kamar, masalah, dan umur', () => {
    const r = buildReminderDigest([m({ kamar: '5', deskripsi: 'AC mati', tgl: '2026-06-10' })], new Date('2026-06-15T08:00:00Z'))
    expect(r.urutan).toHaveLength(1)
    expect(r.teks).toContain('1.')
    expect(r.teks).toContain('Kamar 5')
    expect(r.teks).toContain('AC mati')
    expect(r.teks).toContain('5 hari')
  })
})
```

- [ ] **Step 2: Jalankan, pastikan GAGAL**

Run: `npx vitest run agents/followup-agent/reminder.test.ts`
Expected: FAIL — modul `reminder.ts` belum ada.

- [ ] **Step 3: Implementasi** — `agents/followup-agent/reminder.ts`:

```ts
/**
 * agents/followup-agent/reminder.ts
 * Logika murni untuk pengingat tindak-lanjut keluhan (tanpa I/O, mudah dites).
 */
import type { Maintenance } from '../../core/types.js'

const PRIORITAS_ORDER: Record<Maintenance['prioritas'], number> = { high: 0, medium: 1, low: 2 }
const IKON: Record<Maintenance['prioritas'], string> = { high: '🔴', medium: '🟠', low: '🟡' }

/** Selisih hari dari tgl (YYYY-MM-DD) ke acuan (default hari ini), minimal 0. */
export function umurHari(tgl: string, acuan = new Date()): number {
  const start = new Date(tgl + 'T00:00:00Z')
  const end = new Date(acuan.toISOString().split('T')[0] + 'T00:00:00Z')
  const hari = Math.round((end.getTime() - start.getTime()) / 86_400_000)
  return Math.max(0, hari)
}

/** Keluhan belum selesai (open/in_progress), urut prioritas lalu tertua dulu. */
export function keluhanBelumSelesai(items: Maintenance[]): Maintenance[] {
  return items
    .filter((m) => m.status === 'open' || m.status === 'in_progress')
    .sort((a, b) => {
      const p = PRIORITAS_ORDER[a.prioritas] - PRIORITAS_ORDER[b.prioritas]
      return p !== 0 ? p : a.tgl.localeCompare(b.tgl)
    })
}

export interface ReminderDigest {
  /** Daftar terurut deterministik; nomor tampilan = index + 1 (dipakai juga untuk ACC). */
  urutan: Maintenance[]
  /** Teks siap kirim WA, atau null kalau tidak ada keluhan terbuka. */
  teks: string | null
}

export function buildReminderDigest(items: Maintenance[], acuan = new Date()): ReminderDigest {
  const urutan = keluhanBelumSelesai(items)
  if (urutan.length === 0) return { urutan, teks: null }
  const baris = urutan.map(
    (m, i) => `${i + 1}. ${IKON[m.prioritas]} Kamar ${m.kamar} — ${m.deskripsi} (${umurHari(m.tgl, acuan)} hari, ${m.status})`,
  )
  const teks = [
    `🛠️ *Keluhan belum selesai* (${urutan.length})`,
    ``,
    ...baris,
    ``,
    `Kalau sudah beres, balas "selesai <no>" ya (mis. "selesai 1").`,
  ].join('\n')
  return { urutan, teks }
}
```

- [ ] **Step 4: Jalankan, pastikan LULUS**

Run: `npx vitest run agents/followup-agent/reminder.test.ts`
Expected: PASS.

- [ ] **Step 5: Checkpoint** — `npm run typecheck`.

---

## Task 5: Parser perintah manager (murni) + test

**Files:**
- Create: `agents/followup-agent/commands.ts`
- Test: `agents/followup-agent/commands.test.ts`

- [ ] **Step 1: Tulis test gagal** — `agents/followup-agent/commands.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { parseManagerCommand } from './commands.js'

describe('parseManagerCommand', () => {
  it('ACC pakai nomor', () => {
    expect(parseManagerCommand('selesai 2')).toEqual({ kind: 'ack', by: 'nomor', nomor: 2 })
    expect(parseManagerCommand('beres 1')).toEqual({ kind: 'ack', by: 'nomor', nomor: 1 })
    expect(parseManagerCommand('ACC 3')).toEqual({ kind: 'ack', by: 'nomor', nomor: 3 })
  })
  it('ACC pakai kamar', () => {
    expect(parseManagerCommand('selesai kamar 5')).toEqual({ kind: 'ack', by: 'kamar', kamar: '5' })
  })
  it('minta daftar', () => {
    expect(parseManagerCommand('keluhan apa aja yang belum selesai').kind).toBe('list')
    expect(parseManagerCommand('keluhan').kind).toBe('list')
    expect(parseManagerCommand('daftar keluhan').kind).toBe('list')
  })
  it('tidak dikenali', () => {
    expect(parseManagerCommand('halo').kind).toBe('unknown')
    expect(parseManagerCommand('').kind).toBe('unknown')
  })
})
```

- [ ] **Step 2: Jalankan, pastikan GAGAL**

Run: `npx vitest run agents/followup-agent/commands.test.ts`
Expected: FAIL — `commands.ts` belum ada.

- [ ] **Step 3: Implementasi** — `agents/followup-agent/commands.ts`:

```ts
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

  const isListPhrase = LIST_WORDS.some((w) => t.includes(w)) || t.includes('apa') || t.includes('?')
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
```

- [ ] **Step 4: Jalankan, pastikan LULUS**

Run: `npx vitest run agents/followup-agent/commands.test.ts`
Expected: PASS.

- [ ] **Step 5: Checkpoint** — `npm run typecheck`.

---

## Task 6: Orkestrator followup + tambah `'followup'` ke AgentName

**Files:**
- Modify: `core/activity.ts`
- Create: `agents/followup-agent/index.ts`

- [ ] **Step 1: Tambah agent name** — di `core/activity.ts` baris 10, ubah:
```ts
export type AgentName = 'whatsapp' | 'admin' | 'maintenance' | 'marketing' | 'followup' | 'system'
```

- [ ] **Step 2: Implementasi orkestrator** — `agents/followup-agent/index.ts`:

```ts
/**
 * agents/followup-agent/index.ts
 * Agent Pengingat Tindak-Lanjut: ingatkan owner soal keluhan yang belum di-ACC selesai.
 * Notifikasi real-time saat keluhan masuk tetap di Maintenance Agent; agent ini
 * menambah pengingat berkala + jalur ACC (via WA) untuk owner.
 */
import { createLogger } from '../../core/logger.js'
import { config } from '../../core/config.js'
import { sendText, notifyManager, normalizePhone } from '../../core/messenger.js'
import { emitActivity } from '../../core/activity.js'
import { getAllMaintenance, setMaintenanceStatus } from '../../core/db.js'
import { buildReminderDigest, keluhanBelumSelesai } from './reminder.js'
import { parseManagerCommand } from './commands.js'

const log = createLogger('Followup-Agent')

/** Kirim pengingat keluhan belum selesai ke owner. Mengembalikan jumlah keluhan. */
export async function sendFollowupReminder(): Promise<number> {
  const items = await getAllMaintenance()
  const { urutan, teks } = buildReminderDigest(items)
  if (!teks) {
    log.info('Tidak ada keluhan terbuka — tidak ada pengingat dikirim')
    return 0
  }
  emitActivity('followup', `Mengingatkan ${urutan.length} keluhan belum selesai`, { level: 'warn' })
  await notifyManager(teks).catch(() => {})
  log.info(`Pengingat ${urutan.length} keluhan dikirim ke manager`)
  return urutan.length
}

/**
 * Tangani pesan dari nomor manager sebagai perintah followup.
 * Return true kalau sudah ditangani (caller berhenti); false kalau bukan/abaikan.
 */
export async function handleManagerMessage(from: string, text: string): Promise<boolean> {
  if (!config.managerWaNumber) return false
  if (normalizePhone(from) !== normalizePhone(config.managerWaNumber)) return false

  const cmd = parseManagerCommand(text)
  if (cmd.kind === 'unknown') return false

  const items = await getAllMaintenance().catch(() => [])
  const urutan = keluhanBelumSelesai(items)

  if (cmd.kind === 'list') {
    const { teks } = buildReminderDigest(items)
    await sendText(from, teks ?? 'Sip, nggak ada keluhan yang belum selesai 👍')
    return true
  }

  // cmd.kind === 'ack'
  let target = cmd.by === 'nomor' ? urutan[cmd.nomor - 1] : undefined
  if (cmd.by === 'kamar') {
    const cocok = urutan.filter((m) => m.kamar === cmd.kamar)
    if (cocok.length === 1) target = cocok[0]
    else if (cocok.length > 1) {
      await sendText(from, `Kamar ${cmd.kamar} ada ${cocok.length} keluhan terbuka. Balas pakai nomornya ya (mis. "selesai 2").`)
      return true
    }
  }
  if (!target) {
    await sendText(from, 'Hmm, keluhan yang dimaksud nggak ketemu. Ketik "keluhan" buat lihat daftarnya ya.')
    return true
  }

  try {
    await setMaintenanceStatus(target.id, 'selesai')
    emitActivity('followup', `Keluhan kamar ${target.kamar} ditandai selesai (ACC manager)`, { level: 'success' })
    await sendText(from, `Sip! Keluhan kamar ${target.kamar} (${target.deskripsi}) ditandai selesai ✅`)
  } catch (e) {
    log.error('Gagal set status selesai', e)
    await sendText(from, 'Waduh, gagal update statusnya. Coba lagi sebentar ya.')
  }
  return true
}
```

- [ ] **Step 3: Checkpoint** — `npm run typecheck` (bersih).

---

## Task 7: Wiring — CLI, endpoint task, workflow, & jalur manager di WA

**Files:**
- Create: `agents/followup-agent/cli.ts`
- Create: `workflows/complaint-followup.json`
- Modify: `agents/whatsapp-agent/index.ts`
- Modify: `agents/whatsapp-agent/handle.ts`

- [ ] **Step 1: CLI** — `agents/followup-agent/cli.ts`:

```ts
/**
 * agents/followup-agent/cli.ts
 * Pemicu manual pengingat tindak-lanjut (sebelum n8n di Fase 4).
 *   npx tsx agents/followup-agent/cli.ts reminder
 */
import { sendFollowupReminder } from './index.js'

async function main() {
  const [cmd] = process.argv.slice(2)
  switch (cmd) {
    case 'reminder': {
      const n = await sendFollowupReminder()
      console.log(`Pengingat dikirim untuk ${n} keluhan.`)
      break
    }
    default:
      console.log('Perintah: reminder')
      process.exit(1)
  }
  process.exit(0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
```

- [ ] **Step 2: Endpoint task** — di `agents/whatsapp-agent/index.ts`:

Tambah import (dekat baris 13, setelah import maintenance schedule):
```ts
import { sendFollowupReminder } from '../followup-agent/index.js'
```
Tambah route (setelah baris `app.post('/tasks/ac-maintenance', ...)`):
```ts
app.post('/tasks/complaint-followup', task('complaint-followup', () => sendFollowupReminder()))
```

- [ ] **Step 3: Jalur manager di WA** — di `agents/whatsapp-agent/handle.ts`:

Tambah import (dekat baris 18, setelah import maintenance):
```ts
import { handleManagerMessage } from '../followup-agent/index.js'
```
Di `handleIncoming`, setelah blok `markReadAndTyping(msg.id)` dan SEBELUM penanganan tipe non-teks (sebelum baris `if (msg.kind !== 'text' && msg.kind !== 'image')`), sisipkan:
```ts
  // Pesan dari manager (owner) → coba tangani sebagai perintah followup dulu.
  if (msg.kind === 'text' && (await handleManagerMessage(msg.from, msg.text))) {
    emitActivity('followup', `Perintah manager: "${msg.text}"`)
    return
  }
```

- [ ] **Step 4: Workflow n8n** — `workflows/complaint-followup.json`:

```json
{
  "name": "Kos AI — Pengingat Tindak-Lanjut Keluhan (harian)",
  "nodes": [
    {
      "parameters": {
        "rule": { "interval": [{ "field": "cronExpression", "expression": "0 8 * * *" }] }
      },
      "id": "trigger-followup",
      "name": "Tiap hari jam 08.00",
      "type": "n8n-nodes-base.scheduleTrigger",
      "typeVersion": 1.2,
      "position": [260, 300]
    },
    {
      "parameters": {
        "method": "POST",
        "url": "http://host.docker.internal:3000/tasks/complaint-followup",
        "sendHeaders": true,
        "headerParameters": {
          "parameters": [{ "name": "X-Task-Secret", "value": "GANTI_DENGAN_TASK_SECRET" }]
        },
        "sendBody": true,
        "specifyBody": "json",
        "jsonBody": "={}",
        "options": {}
      },
      "id": "http-followup",
      "name": "Panggil /tasks/complaint-followup",
      "type": "n8n-nodes-base.httpRequest",
      "typeVersion": 4.2,
      "position": [520, 300]
    }
  ],
  "connections": {
    "Tiap hari jam 08.00": {
      "main": [[{ "node": "Panggil /tasks/complaint-followup", "type": "main", "index": 0 }]]
    }
  },
  "active": false,
  "settings": { "executionOrder": "v1" },
  "tags": [{ "name": "kos-ai" }]
}
```

- [ ] **Step 5: Checkpoint** — `npm run typecheck` (bersih) + `npm test` (hijau).

- [ ] **Step 6: Smoke test CLI** (DRY_RUN aktif → tidak benar-benar kirim WA, hanya log; aman tanpa kredensial Firestore hanya jika `getAllMaintenance` bisa diakses — kalau tak ada kredensial, akan error koneksi: itu wajar, cukup pastikan tidak ada error tipe/impor).

Run: `npx tsx agents/followup-agent/cli.ts reminder`
Expected: jalan tanpa error impor/tipe; tampil log "[DRY_RUN]" atau pesan "Tidak ada keluhan"/error koneksi Firestore (kalau kredensial belum ada).

---

## Task 8: Hapus marketing-agent & rapikan persona/dependency

**Files:**
- Delete: `agents/marketing-agent/index.ts`, `agents/marketing-agent/mamikos-monitor.ts` (seluruh folder)
- Modify: `config/personalities.json`
- Modify: `package.json`

Catatan: tidak ada kode yang meng-import `marketing-agent` (sudah diverifikasi), jadi penghapusan aman.

- [ ] **Step 1: Hapus folder**

Run: `rm -rf "agents/marketing-agent"`
Expected: folder hilang.

- [ ] **Step 2: Ganti persona** — di `config/personalities.json`, ganti blok `"marketing": { ... }` (baris 38-42) dengan:
```json
  "followup": {
    "nama": "Asisten Tindak-Lanjut",
    "peran": "Mengingatkan owner soal keluhan yang belum selesai dan menandai selesai saat di-ACC.",
    "sifat": "Ringkas, pengingat yang sopan tapi tegas. Tidak bertele-tele."
  }
```

- [ ] **Step 3: Hapus dependency puppeteer** — di `package.json`, hapus baris `"puppeteer": "^25.1.0",` dari `devDependencies`. (Tidak perlu `npm uninstall`; dependency tinggal tak tercantum. Opsional jalankan `npm prune` nanti.)

- [ ] **Step 4: Checkpoint** — `npm run typecheck` (bersih) + `npm test` (hijau). Pastikan tak ada referensi `marketing-agent` tersisa.

Run: `grep -rn "marketing-agent" --include=*.ts .`
Expected: tidak ada hasil (selain mungkin docs/ROADMAP — itu boleh).

---

# ITEM 3 — Cleanup

## Task 9: DRY `stripFence` ke `core/llm-json.ts`

**Files:**
- Create: `core/llm-json.ts`
- Modify: `agents/whatsapp-agent/router.ts`, `agents/admin-agent/transfer-verifier.ts`, `agents/maintenance-agent/complaint-handler.ts`

Ketiga `stripFence` identik: `s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()`.

- [ ] **Step 1: Buat util bersama** — `core/llm-json.ts`:

```ts
/**
 * core/llm-json.ts
 * Util kecil untuk membersihkan output JSON dari LLM (mis. ```json fence).
 */

/** Buang pembungkus ```json ... ``` dari output model. */
export function stripFence(s: string): string {
  return s
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()
}
```

- [ ] **Step 2: Pakai di router.ts** — hapus definisi lokal `stripFence` (baris 59-61) dan tambah import di atas:
```ts
import { stripFence } from '../../core/llm-json.js'
```

- [ ] **Step 3: Pakai di transfer-verifier.ts** — hapus definisi lokal `stripFence` (baris 52-58, termasuk komentar di atasnya) dan tambah import:
```ts
import { stripFence } from '../../core/llm-json.js'
```

- [ ] **Step 4: Pakai di complaint-handler.ts** — hapus definisi lokal `stripFence` (baris 41-43) dan tambah import:
```ts
import { stripFence } from '../../core/llm-json.js'
```

- [ ] **Step 5: Verifikasi tak ada definisi duplikat tersisa**

Run: `grep -rn "function stripFence" --include=*.ts .`
Expected: hanya 1 hasil — `core/llm-json.ts`.

- [ ] **Step 6: Checkpoint** — `npm run typecheck` (bersih) + `npm test` (hijau).

---

## Task 10: Rapikan prioritas `medium` mati

**Files:**
- Modify: `agents/maintenance-agent/complaint-handler.ts`

`prioritasOf` mengklaim bisa mengembalikan `'medium'` padahal tak pernah. Tidak ada cabang switch nyata, jadi cukup persempit tipe kembalian + dokumentasikan. (Tipe `Maintenance.prioritas` di `core/types.ts` JANGAN diubah — itu milik web app.)

- [ ] **Step 1: Persempit signature** — di `complaint-handler.ts`, ubah `prioritasOf` (baris 24-27) jadi:
```ts
/**
 * Map kategori → prioritas Maintenance. AI hanya menghasilkan 'low'/'high'
 * (web app boleh memakai 'medium'); 'berat' = high, 'ringan' = low.
 */
export function prioritasOf(kategori: 'ringan' | 'berat'): 'low' | 'high' {
  return kategori === 'berat' ? 'high' : 'low'
}
```
`'low' | 'high'` tetap assignable ke field `Maintenance.prioritas` (`'low' | 'medium' | 'high'`), jadi `addMaintenance` tetap valid.

- [ ] **Step 2: Checkpoint terakhir** — jalankan seluruh verifikasi:

Run: `npm run typecheck`
Expected: tanpa error.

Run: `npm test`
Expected: SEMUA suite PASS (transfer-match, reminder, commands, + test lama whatsapp/maintenance/dedup/messenger/kos-info).

---

## Verifikasi akhir (definition of done)
- [ ] `npm run typecheck` bersih.
- [ ] `npm test` semua hijau (termasuk 3 file test baru/diperluas).
- [ ] `grep -rn "marketing-agent" --include=*.ts .` kosong; `grep -rn "function stripFence" --include=*.ts .` hanya 1.
- [ ] Admin: pembayaran sebagian tercatat `kurang` + manager dinotif; duplikat hari-sama dilewati; pelunasan kumulatif benar.
- [ ] Followup: `sendFollowupReminder()` kirim digest bernomor; manager bisa "keluhan" (list) & "selesai N"/"acc kamar X" (ACC → status `selesai`).
```
