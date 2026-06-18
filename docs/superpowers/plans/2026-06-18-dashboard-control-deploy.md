# Dashboard Kontrol & Monitoring + Deploy 24/7 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bot bisa di-Start/Stop dari dashboard (sambung/putus WhatsApp), dashboard menampilkan pemakaian Gemini harian, dashboard dilindungi password, dan ada jalur deploy 24/7 via pm2.

**Architecture:** Kontrol in-process — bot = satu proses Node; tombol dashboard memanggil endpoint `/control/start|stop` yang menyambung/memutus koneksi Baileys (auth tetap tersimpan). Pemakaian Gemini dihitung lokal di `llm-client` (tak ada API sisa kuota resmi) lalu ditampilkan. Express dilindungi Basic Auth. Deploy lewat pm2.

**Tech Stack:** TypeScript ESM, tsx, vitest, Express, Baileys, `@google/genai`, pm2.

**Spec:** `docs/superpowers/specs/2026-06-18-dashboard-control-deploy-design.md`

> **Git:** Folder BUKAN git repo. Tiap task diakhiri **Checkpoint** (`npm run typecheck && npm test`) sebagai ganti commit.
> **ESM:** impor file lokal pakai ekstensi `.js`.

---

## File Structure

Baru: `core/gemini-usage.ts`, `core/basic-auth.ts`, `ecosystem.config.cjs`, `docs/DEPLOY-24-7.md` (+ test untuk gemini-usage & basic-auth & llm-client hook & lifecycle).
Diubah: `core/config.ts`, `core/llm-client.ts`, `core/whatsapp-baileys.ts`, `agents/whatsapp-agent/index.ts`, `dashboard/index.html`.

---

## Task 1: Config — var baru (dashboard auth + limit Gemini)

**Files:** Modify `core/config.ts`; Test `core/config.test.ts` (sudah ada).

- [ ] **Step 1: Tambah assertion ke test `core/config.test.ts`** (di dalam `describe('config.intake'...)` atau describe baru):

```ts
describe('config dashboard & gemini', () => {
  it('punya default dashboard + limit gemini', () => {
    expect(config.dashboardUser).toBe('admin')
    expect(typeof config.dashboardPassword).toBe('string')
    expect(config.geminiDailyLimit).toBe(200)
  })
})
```
Tambahkan import `config` bila belum ada (sudah ada di file itu).

- [ ] **Step 2: Run → fail.** `npx vitest run core/config.test.ts` → FAIL (properti undefined).

- [ ] **Step 3: Implement.** Di objek `config` `core/config.ts` (setelah blok `intake`), tambah:
```ts
  // Dashboard (proteksi + monitoring)
  dashboardUser: req('DASHBOARD_USER') || 'admin',
  dashboardPassword: req('DASHBOARD_PASSWORD'),
  geminiDailyLimit: Number(req('GEMINI_DAILY_LIMIT') || '200'),
```

- [ ] **Step 4: Run → pass.** `npx vitest run core/config.test.ts` → PASS.

- [ ] **Step 5: Checkpoint.** `npm run typecheck && npx vitest run core/config.test.ts`.

---

## Task 2: `core/gemini-usage.ts` — meter pemakaian harian

**Files:** Create `core/gemini-usage.ts`; Test `core/gemini-usage.test.ts`.

- [ ] **Step 1: Failing test `core/gemini-usage.test.ts`:**
```ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// File I/O dimock supaya tak menyentuh disk & tak ada kontaminasi antar-test.
vi.mock('node:fs', () => ({
  existsSync: () => false,
  readFileSync: () => '',
  writeFileSync: vi.fn(),
  mkdirSync: vi.fn(),
}))

import { recordUsage, getUsage, _resetUsage } from './gemini-usage.js'

describe('gemini-usage', () => {
  beforeEach(() => { _resetUsage(); vi.useFakeTimers(); vi.setSystemTime(new Date('2026-06-18T10:00:00Z')) })
  afterEach(() => vi.useRealTimers())

  it('menghitung request + token', () => {
    recordUsage({ promptTokenCount: 10, candidatesTokenCount: 5 })
    recordUsage({ promptTokenCount: 3, candidatesTokenCount: 2 })
    const u = getUsage()
    expect(u.requests).toBe(2)
    expect(u.promptTokens).toBe(13)
    expect(u.outputTokens).toBe(7)
    expect(u.limit).toBe(200)
    expect(u.sisa).toBe(198)
  })

  it('reset otomatis saat ganti hari', () => {
    recordUsage({ promptTokenCount: 1 })
    expect(getUsage().requests).toBe(1)
    vi.setSystemTime(new Date('2026-06-19T00:01:00Z'))
    expect(getUsage().requests).toBe(0)
  })

  it('tak melempar walau usage kosong', () => {
    expect(() => recordUsage()).not.toThrow()
    expect(getUsage().requests).toBe(1)
  })
})
```

- [ ] **Step 2: Run → fail.** `npx vitest run core/gemini-usage.test.ts` → FAIL (module not found).

- [ ] **Step 3: Implement `core/gemini-usage.ts`:**
```ts
/**
 * Meter pemakaian Gemini harian (estimasi LOKAL — Google tak punya API sisa kuota).
 * Hitung jumlah request + token (dari res.usageMetadata), reset tiap ganti tanggal (UTC),
 * disimpan ke data/gemini-usage.json agar tak hilang saat proses restart. Best-effort: tak
 * pernah melempar (monitoring tak boleh ganggu alur LLM).
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { config } from './config.js'
import { createLogger } from './logger.js'

const log = createLogger('GeminiUsage')
const FILE = resolve(process.cwd(), 'data', 'gemini-usage.json')

interface Usage { date: string; requests: number; promptTokens: number; outputTokens: number }
let state: Usage | null = null

function today(): string {
  return new Date().toISOString().slice(0, 10) // YYYY-MM-DD (UTC) — estimasi
}

function fresh(): Usage {
  return { date: today(), requests: 0, promptTokens: 0, outputTokens: 0 }
}

function load(): Usage {
  if (state) return state
  try {
    if (existsSync(FILE)) state = JSON.parse(readFileSync(FILE, 'utf8')) as Usage
  } catch { /* abaikan file rusak */ }
  if (!state) state = fresh()
  return state
}

function rollover(): void {
  const s = load()
  if (s.date !== today()) state = fresh()
}

function persist(): void {
  try {
    mkdirSync(resolve(process.cwd(), 'data'), { recursive: true })
    writeFileSync(FILE, JSON.stringify(state))
  } catch (e) {
    log.warn('Gagal simpan gemini-usage (diabaikan)', e)
  }
}

export function recordUsage(usage?: { promptTokenCount?: number; candidatesTokenCount?: number }): void {
  try {
    rollover()
    const s = load()
    s.requests += 1
    s.promptTokens += usage?.promptTokenCount ?? 0
    s.outputTokens += usage?.candidatesTokenCount ?? 0
    persist()
  } catch { /* monitoring tak boleh ganggu alur utama */ }
}

export function getUsage(): {
  date: string; requests: number; promptTokens: number; outputTokens: number; limit: number; sisa: number
} {
  rollover()
  const s = load()
  const limit = config.geminiDailyLimit
  return { date: s.date, requests: s.requests, promptTokens: s.promptTokens, outputTokens: s.outputTokens, limit, sisa: Math.max(0, limit - s.requests) }
}

/** Khusus test. */
export function _resetUsage(): void { state = null }
```

- [ ] **Step 4: Run → pass.** `npx vitest run core/gemini-usage.test.ts` → PASS (3 tests).

- [ ] **Step 5: Checkpoint.** `npm run typecheck && npx vitest run core/gemini-usage.test.ts`.

---

## Task 3: Hook `recordUsage` ke `core/llm-client.ts`

**Files:** Modify `core/llm-client.ts`; Test `core/llm-client.test.ts` (baru).

- [ ] **Step 1: Failing test `core/llm-client.test.ts`:**
```ts
import { describe, it, expect, vi } from 'vitest'

const generateContent = vi.fn(async () => ({ text: 'halo', usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } }))
vi.mock('@google/genai', () => ({ GoogleGenAI: vi.fn(() => ({ models: { generateContent } })) }))
const recordUsage = vi.fn()
vi.mock('./gemini-usage.js', () => ({ recordUsage }))

import { chat, vision } from './llm-client.js'

describe('llm-client mencatat pemakaian', () => {
  it('chat memanggil recordUsage dengan usageMetadata', async () => {
    recordUsage.mockClear()
    const out = await chat({ system: 's', messages: [{ role: 'user', content: 'hi' }] })
    expect(out).toBe('halo')
    expect(recordUsage).toHaveBeenCalledWith({ promptTokenCount: 10, candidatesTokenCount: 5 })
  })

  it('vision juga mencatat pemakaian', async () => {
    recordUsage.mockClear()
    await vision({ prompt: 'baca', imageBase64: 'x' })
    expect(recordUsage).toHaveBeenCalledTimes(1)
  })
})
```
(Catatan: `.env` di repo sudah berisi `GEMINI_API_KEY`, jadi `assertConfig(['gemini'])` lolos; SDK-nya dimock sehingga tak ada panggilan nyata.)

- [ ] **Step 2: Run → fail.** `npx vitest run core/llm-client.test.ts` → FAIL (recordUsage tak dipanggil).

- [ ] **Step 3: Implement.** Di `core/llm-client.ts`:
  - Tambah import: `import { recordUsage } from './gemini-usage.js'`.
  - Di `chat()`, setelah `const res = await getClient().models.generateContent({...})` dan SEBELUM `return`, tambah: `recordUsage(res.usageMetadata)`.
  - Sama di `vision()`: setelah `const res = ...generateContent(...)`, tambah `recordUsage(res.usageMetadata)` sebelum `return`.

  Contoh untuk `chat()`:
```ts
    const res = await getClient().models.generateContent({ /* ...tak berubah... */ })
    recordUsage(res.usageMetadata)
    return (res.text ?? '').trim()
```

- [ ] **Step 4: Run → pass.** `npx vitest run core/llm-client.test.ts` → PASS (2 tests).

- [ ] **Step 5: Checkpoint.** `npm run typecheck && npx vitest run core/llm-client.test.ts`.

---

## Task 4: `core/basic-auth.ts` — middleware proteksi

**Files:** Create `core/basic-auth.ts`; Test `core/basic-auth.test.ts`.

- [ ] **Step 1: Failing test `core/basic-auth.test.ts`:**
```ts
import { describe, it, expect, vi } from 'vitest'
import { basicAuth } from './basic-auth.js'

function fakeRes() {
  return { statusCode: 0, headers: {} as Record<string, string>, body: '',
    set(k: string, v: string) { this.headers[k] = v; return this },
    status(c: number) { this.statusCode = c; return this },
    send(b: string) { this.body = b; return this } } as any
}
const cred = Buffer.from('admin:rahasia').toString('base64')

describe('basicAuth', () => {
  const mw = basicAuth({ user: 'admin', password: 'rahasia', openPaths: ['/health', '/assets'] })

  it('tolak tanpa header → 401 + WWW-Authenticate', () => {
    const res = fakeRes(); const next = vi.fn()
    mw({ path: '/dashboard', headers: {} } as any, res, next)
    expect(next).not.toHaveBeenCalled()
    expect(res.statusCode).toBe(401)
    expect(res.headers['WWW-Authenticate']).toContain('Basic')
  })

  it('tolak password salah → 401', () => {
    const res = fakeRes(); const next = vi.fn()
    mw({ path: '/dashboard', headers: { authorization: 'Basic ' + Buffer.from('admin:salah').toString('base64') } } as any, res, next)
    expect(next).not.toHaveBeenCalled()
    expect(res.statusCode).toBe(401)
  })

  it('terima kredensial benar → next()', () => {
    const res = fakeRes(); const next = vi.fn()
    mw({ path: '/dashboard', headers: { authorization: 'Basic ' + cred } } as any, res, next)
    expect(next).toHaveBeenCalled()
  })

  it('lewati openPaths tanpa auth', () => {
    const res = fakeRes(); const next = vi.fn()
    mw({ path: '/health', headers: {} } as any, res, next)
    expect(next).toHaveBeenCalled()
  })

  it('password kosong → terbuka (next)', () => {
    const open = basicAuth({ user: 'admin', password: '', openPaths: [] })
    const res = fakeRes(); const next = vi.fn()
    open({ path: '/dashboard', headers: {} } as any, res, next)
    expect(next).toHaveBeenCalled()
  })
})
```

- [ ] **Step 2: Run → fail.** `npx vitest run core/basic-auth.test.ts` → FAIL (module not found).

- [ ] **Step 3: Implement `core/basic-auth.ts`:**
```ts
/**
 * Middleware Express: HTTP Basic Auth sederhana untuk melindungi dashboard & endpoint kontrol.
 * openPaths (mis. /health, /assets) dilewati. Password kosong → terbuka (peringatan dicetak
 * saat startup oleh pemanggil). Endpoint /tasks/* punya proteksi sendiri (X-Task-Secret).
 */
import type { Request, Response, NextFunction } from 'express'

export function basicAuth(opts: { user: string; password: string; openPaths?: string[] }) {
  const open = opts.openPaths ?? []
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!opts.password) return next() // tak diset → terbuka
    if (open.some((p) => req.path === p || req.path.startsWith(p))) return next()
    const hdr = (req.headers.authorization as string) || ''
    const [scheme, encoded] = hdr.split(' ')
    if (scheme === 'Basic' && encoded) {
      const [u, p] = Buffer.from(encoded, 'base64').toString().split(':')
      if (u === opts.user && p === opts.password) return next()
    }
    res.set('WWW-Authenticate', 'Basic realm="Kos Dashboard"').status(401).send('Autentikasi diperlukan')
  }
}
```

- [ ] **Step 4: Run → pass.** `npx vitest run core/basic-auth.test.ts` → PASS (5 tests).

- [ ] **Step 5: Checkpoint.** `npm run typecheck && npx vitest run core/basic-auth.test.ts`.

---

## Task 5: `core/whatsapp-baileys.ts` — siklus-hidup start/stop/resume

**Files:** Modify `core/whatsapp-baileys.ts`; Test `core/whatsapp-baileys.test.ts` (baru).

Tujuan: bisa Stop (putus, auth tetap) & Start (sambung lagi tanpa QR), dengan auto-reconnect yang
menghormati stop yang disengaja, plus `getBotStatus()`.

- [ ] **Step 1: Failing test `core/whatsapp-baileys.test.ts`:**
```ts
import { describe, it, expect } from 'vitest'
import { getBotStatus, stopWhatsApp } from './whatsapp-baileys.js'

describe('lifecycle WA', () => {
  it('status awal disconnected', () => {
    expect(getBotStatus().state).toBe('disconnected')
  })
  it('stopWhatsApp aman saat belum tersambung & set disconnected', async () => {
    await stopWhatsApp()
    expect(getBotStatus().state).toBe('disconnected')
    expect(getBotStatus().connectedSince).toBeNull()
  })
})
```

- [ ] **Step 2: Run → fail.** `npx vitest run core/whatsapp-baileys.test.ts` → FAIL (export tak ada).

- [ ] **Step 3: Implement.** Refactor `core/whatsapp-baileys.ts`:
  - Tambah import paling atas: `import { cancelAllReplies } from './reply-scheduler.js'` dan `import { emitActivity } from './activity.js'`.
  - Tambah state modul (dekat `let sock`):
```ts
type BotState = 'connected' | 'connecting' | 'disconnected'
let botState: BotState = 'disconnected'
let connectedSince: string | null = null
let intentionalStop = false
let lastOnMessage: ((m: IncomingMessage) => Promise<void>) | null = null

function setState(s: BotState): void {
  if (botState === s) return
  botState = s
  if (s === 'connected') { connectedSince = new Date().toISOString(); emitActivity('system', 'Bot WhatsApp tersambung', { level: 'success' }) }
  if (s === 'disconnected') { connectedSince = null; emitActivity('system', 'Bot WhatsApp terputus', { level: 'warn' }) }
}

export function getBotStatus(): { state: BotState; connectedSince: string | null } {
  return { state: botState, connectedSince }
}
```
  - Ekstrak isi `startWhatsApp` ke fungsi privat `connect(onMessage)`, lalu:
```ts
export async function startWhatsApp(onMessage: (m: IncomingMessage) => Promise<void>): Promise<void> {
  lastOnMessage = onMessage
  intentionalStop = false
  await connect(onMessage)
}

/** Sambungkan lagi setelah di-stop (auth tersimpan → tanpa QR ulang). */
export async function resumeWhatsApp(): Promise<void> {
  if (botState === 'connected' || botState === 'connecting') return
  if (!lastOnMessage) { log.warn('resumeWhatsApp dipanggil sebelum startWhatsApp'); return }
  intentionalStop = false
  await connect(lastOnMessage)
}

/** Putuskan koneksi WhatsApp (TANPA logout → auth tetap). Bot benar-benar offline. */
export async function stopWhatsApp(): Promise<void> {
  intentionalStop = true
  cancelAllReplies()
  try {
    sock?.ev.removeAllListeners()
    sock?.end(undefined)
  } catch (e) {
    log.warn('Error saat stop (diabaikan)', e)
  }
  sock = null
  setState('disconnected')
}

async function connect(onMessage: (m: IncomingMessage) => Promise<void>): Promise<void> {
  setState('connecting')
  const { state, saveCreds } = await useMultiFileAuthState(resolve(process.cwd(), 'data', 'baileys-auth'))
  sock = makeWASocket({ auth: state, logger: silent })
  sock.ev.on('creds.update', saveCreds)
  sock.ev.on('contacts.upsert', (cs) => cs.forEach((c) => rememberContact(c as any)))
  sock.ev.on('contacts.update', (cs) => cs.forEach((c) => rememberContact(c as any)))
  sock.ev.on('messaging-history.set', ({ contacts }) => contacts?.forEach((c) => rememberContact(c as any)))

  sock.ev.on('connection.update', (u) => {
    const { connection, lastDisconnect, qr } = u
    if (qr) {
      log.info('Scan QR ini dari WhatsApp HP (Settings → Linked Devices → Link a Device):')
      qrcode.generate(qr, { small: true })
    }
    if (connection === 'open') setState('connected')
    if (connection === 'close') {
      const code = (lastDisconnect?.error as Boom)?.output?.statusCode
      setState('disconnected')
      if (intentionalStop) { log.info('Koneksi ditutup (stop disengaja).'); return }
      if (code === DisconnectReason.loggedOut) {
        log.error('WhatsApp logout — hapus folder data/baileys-auth lalu jalankan ulang untuk scan QR baru.')
      } else {
        log.warn(`Koneksi WA putus (code ${code}), menyambung ulang...`)
        connect(onMessage)
      }
    }
  })

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    // ...SALIN PERSIS blok messages.upsert yang ada sekarang (log upsert, filter notify,
    //    baileysToIncoming, remember, rememberReplyJid, onMessage)...
  })
}
```
  **PENTING:** pindahkan blok `messages.upsert` yang ADA SEKARANG apa adanya ke dalam `connect`
  (jangan ubah logika LID/reply/dedup-nya). Hanya pembungkusnya yang berubah jadi `connect`.

- [ ] **Step 4: Run → pass.** `npx vitest run core/whatsapp-baileys.test.ts` → PASS (2 tests).

- [ ] **Step 5: Checkpoint.** `npm run typecheck && npm test` (pastikan seluruh suite tetap hijau).

---

## Task 6: `agents/whatsapp-agent/index.ts` — Basic Auth + `/status` + `/control/*`

**Files:** Modify `agents/whatsapp-agent/index.ts`. (Tanpa test otomatis — endpoint tipis; unit di Task 2/4/5; diverifikasi typecheck + smoke Task 9.)

- [ ] **Step 1: Tambah import** (dekat import lain):
```ts
import { config } from '../../core/config.js'
import { basicAuth } from '../../core/basic-auth.js'
import { getUsage } from '../../core/gemini-usage.js'
import { startWhatsApp, stopWhatsApp, resumeWhatsApp, getBotStatus } from '../../core/whatsapp-baileys.js'
```
(`config` & `startWhatsApp` mungkin sudah diimpor — gabungkan, jangan dobel.)

- [ ] **Step 2: Pasang Basic Auth** SETELAH `app.use(express.json())` dan SEBELUM route lain:
```ts
// Proteksi dashboard & kontrol. /health, /favicon, /assets, /tasks (punya X-Task-Secret) dibuka.
app.use(basicAuth({
  user: config.dashboardUser,
  password: config.dashboardPassword,
  openPaths: ['/health', '/favicon.ico', '/assets', '/tasks'],
}))
if (!config.dashboardPassword) {
  log.warn('⚠️  DASHBOARD_PASSWORD kosong — dashboard TERBUKA untuk siapa saja. Isi di .env sebelum deploy publik.')
}
```

- [ ] **Step 3: Tambah endpoint status + kontrol** (setelah route `/events`, sebelum blok `/tasks`):
```ts
app.get('/status', (_req, res) => res.json({ bot: getBotStatus(), gemini: getUsage() }))

app.post('/control/start', async (_req, res) => {
  try { await resumeWhatsApp(); res.json({ ok: true, state: getBotStatus().state }) }
  catch (e) { log.error('Gagal start bot', e); res.status(500).json({ ok: false, error: String(e) }) }
})

app.post('/control/stop', async (_req, res) => {
  try { await stopWhatsApp(); res.json({ ok: true, state: getBotStatus().state }) }
  catch (e) { log.error('Gagal stop bot', e); res.status(500).json({ ok: false, error: String(e) }) }
})
```

- [ ] **Step 4: Checkpoint.** `npm run typecheck && npm test` → semua hijau (tak ada test baru, pastikan tak ada regresi/typecheck error).

---

## Task 7: `dashboard/index.html` — pill status, tombol Start/Stop, meter Gemini

**Files:** Modify `dashboard/index.html`. (Verifikasi manual — dashboard tak punya test otomatis.)

- [ ] **Step 1: READ `dashboard/index.html`** untuk menemukan elemen header & gaya yang ada (ikuti pola CSS/JS yang sudah ada; jangan rombak total).

- [ ] **Step 2: Tambah markup** di area header/atas dashboard:
```html
<div id="botbar" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:8px 0">
  <span id="botpill" style="padding:4px 10px;border-radius:999px;background:#444;color:#fff;font-size:13px">● —</span>
  <button id="btnStart" style="display:none">Start Bot</button>
  <button id="btnStop"  style="display:none">Stop Bot</button>
  <span id="gemini" style="font-size:13px;color:#ccc"></span>
  <div style="flex:1;min-width:120px;max-width:240px;height:8px;background:#333;border-radius:4px;overflow:hidden">
    <div id="geminibar" style="height:100%;width:0;background:#4caf50"></div>
  </div>
</div>
```

- [ ] **Step 3: Tambah script polling** (sebelum `</body>`, atau di blok script yang ada):
```html
<script>
async function refreshStatus() {
  try {
    const r = await fetch('/status'); if (!r.ok) return
    const { bot, gemini } = await r.json()
    const pill = document.getElementById('botpill')
    const map = { connected: ['🟢 Tersambung', '#1b5e20'], connecting: ['🟡 Menyambung…', '#946c00'], disconnected: ['🔴 Terputus', '#7f1d1d'] }
    const [txt, bg] = map[bot.state] || ['—', '#444']
    pill.textContent = txt; pill.style.background = bg
    document.getElementById('btnStart').style.display = bot.state === 'disconnected' ? '' : 'none'
    document.getElementById('btnStop').style.display  = bot.state === 'connected'   ? '' : 'none'
    const pct = gemini.limit ? Math.min(100, Math.round(gemini.requests / gemini.limit * 100)) : 0
    document.getElementById('gemini').textContent = `Gemini: ${gemini.requests}/${gemini.limit} req hari ini · ${gemini.promptTokens + gemini.outputTokens} token`
    const bar = document.getElementById('geminibar')
    bar.style.width = pct + '%'
    bar.style.background = pct > 95 ? '#c62828' : pct > 80 ? '#f9a825' : '#4caf50'
  } catch {}
}
document.getElementById('btnStart').onclick = async () => { await fetch('/control/start', { method: 'POST' }); refreshStatus() }
document.getElementById('btnStop').onclick  = async () => { if (confirm('Yakin matikan bot? Bot berhenti menerima & membalas pesan.')) { await fetch('/control/stop', { method: 'POST' }); refreshStatus() } }
refreshStatus(); setInterval(refreshStatus, 5000)
</script>
```
(Browser otomatis menyertakan kredensial Basic Auth pada fetch ke origin yang sama setelah login.)

- [ ] **Step 4: Verifikasi manual** (di Task 9): buka dashboard, pastikan pill & meter tampil, tombol Start/Stop muncul sesuai state.

- [ ] **Step 5: Checkpoint.** `npm run typecheck` (HTML tak kena typecheck; pastikan tak ada file lain rusak) `&& npm test`.

---

## Task 8: Deploy 24/7 — `ecosystem.config.cjs` + `docs/DEPLOY-24-7.md`

**Files:** Create `ecosystem.config.cjs`, `docs/DEPLOY-24-7.md`. (Tanpa test.)

- [ ] **Step 1: Buat `ecosystem.config.cjs`:**
```js
// Konfigurasi pm2 untuk menjalankan bot 24/7 (auto-restart + auto-start saat server reboot).
module.exports = {
  apps: [{
    name: 'kos-bot',
    script: 'npm',
    args: 'start',
    cwd: __dirname,
    autorestart: true,
    max_restarts: 20,
    restart_delay: 5000,
    time: true,
    env: { NODE_ENV: 'production' },
  }],
}
```

- [ ] **Step 2: Buat `docs/DEPLOY-24-7.md`** dengan panduan lengkap:
```markdown
# Deploy Kos-Bot 24/7 (pm2)

Bot ini perlu host yang nyala terus. Pilihan murah: VPS lokal Jakarta (Biznet Gio/IDCloudHost/
Domainesia, bisa bayar lokal), Contabo/Vultr/DigitalOcean Singapore, atau Hetzner (EU). Spek
1 vCPU / 1GB RAM sudah cukup.

## Langkah
1. Provision VM (Ubuntu 22.04+). Catat IP publik.
2. Install Node 20+ & pm2:
   ```
   curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
   sudo apt-get install -y nodejs
   sudo npm i -g pm2
   ```
3. Copy project ke server (scp/rsync/git). Sertakan:
   - `.env` — isi `GEMINI_API_KEY`, `GEMINI_MODEL`, `MANAGER_WA_NUMBER`, `DASHBOARD_PASSWORD`
     (WAJIB diisi sebelum publik!), `GEMINI_DAILY_LIMIT`, dan `DRY_RUN=false` saat produksi.
   - `config/serviceAccount.json` (kredensial Firebase).
   - (auth WhatsApp `data/baileys-auth` akan dibuat saat scan QR pertama — boleh tak dibawa.)
4. Install deps: `npm ci`.
5. Jalankan & scan QR:
   ```
   pm2 start ecosystem.config.cjs
   pm2 logs kos-bot     # QR muncul di sini → scan dari WhatsApp HP kos (Linked Devices)
   ```
6. Persisten saat reboot:
   ```
   pm2 save
   pm2 startup          # jalankan perintah yang ditampilkan (sudo ...)
   ```
7. Buka dashboard: `http://IP_SERVER:3000/dashboard` → login (user `admin` / password dari .env).
8. **Keamanan:** buka HANYA port yang perlu di firewall (mis. `ufw allow 22`, `ufw allow 3000`),
   dan WAJIB set `DASHBOARD_PASSWORD`. Pertimbangkan reverse-proxy + HTTPS (nginx/caddy) bila perlu.

## Operasional
- Lihat log: `pm2 logs kos-bot`. Status: `pm2 status`. Restart: `pm2 restart kos-bot`.
- Start/Stop bot tak perlu SSH — pakai tombol di dashboard.
- Catatan: Baileys melanggar ToS WhatsApp (risiko nomor diblokir) — sudah disadari.
```

- [ ] **Step 3: Checkpoint.** `npm run typecheck && npm test` (pastikan tak ada yang rusak; file ini tak memengaruhi build).

---

## Task 9: Verifikasi akhir + smoke manual

- [ ] **Step 1: Full check.** `npm run typecheck && npm test` → typecheck bersih; semua test (lama + baru) hijau.

- [ ] **Step 2: Smoke lokal (DRY_RUN=true, aman).** `npm run dev`, lalu di browser:
  - Buka `http://localhost:3000/dashboard` → muncul dialog login → masuk pakai `DASHBOARD_PASSWORD` (set sementara di `.env`).
  - Pill status menunjukkan koneksi; meter Gemini tampil "0/200 req" (bertambah saat ada pesan diproses).
  - Klik **Stop** → pill jadi 🔴 Terputus, log "Bot WhatsApp terputus"; klik **Start** → 🟡→🟢 tanpa scan QR ulang.
  - `GET /status` (via browser/login) mengembalikan `{ bot, gemini }`.
  - Tanpa login / password salah → 401.

- [ ] **Step 3: (Opsional) Deploy** ikuti `docs/DEPLOY-24-7.md` ke host pilihan; verifikasi auto-restart (`pm2 restart`) dan reboot-persistence (`pm2 save`+`startup`).

---

## Self-Review (dijalankan saat penulisan)

- **Spec coverage:** kontrol lifecycle (T5), API control+status (T6), meter Gemini (T2+T3), auth (T4+T6),
  UI dashboard (T7), deploy/pm2 (T8), config (T1). ✔
- **Placeholder scan:** tak ada TBD/"handle errors" tanpa kode. Satu instruksi "SALIN PERSIS blok
  messages.upsert" di T5 — disengaja (memindah blok yang sudah ada apa adanya, bukan placeholder). ✔
- **Type consistency:** `getBotStatus(): {state, connectedSince}`, `stopWhatsApp()/resumeWhatsApp()/startWhatsApp()`,
  `recordUsage(usage?)`, `getUsage(): {date,requests,promptTokens,outputTokens,limit,sisa}`,
  `basicAuth({user,password,openPaths})`, `config.dashboardUser/dashboardPassword/geminiDailyLimit` —
  konsisten lintas task & dengan dashboard JS (`bot.state`, `gemini.requests/limit/promptTokens/outputTokens`). ✔
