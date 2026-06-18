# Spec: Kontrol & Monitoring Dashboard + Deploy 24/7

Tanggal: 2026-06-18
Status: Disetujui ("gas terus")

## Masalah / Tujuan

1. **Bot harus bisa jalan 24/7 tanpa komputer user nyala.** Saat ini bot hidup hanya selama
   `npm run start`/`dev` jalan di PC user. Perlu jalur deploy ke host always-on.
2. **Start/Stop bot dari dashboard.** User mau menyalakan/mematikan bot tanpa SSH/terminal.
3. **Monitor pemakaian Gemini di dashboard.** User mau tahu "sisa berapa" kuota harian.

## Kenyataan teknis penting

- **Gemini free tier tidak punya API "sisa kuota".** Google tidak mengekspos sisa limit; hanya
  membalas 429 saat habis. Maka pemakaian **dihitung lokal** (jumlah panggilan + token via
  `res.usageMetadata`) lalu ditampilkan terhadap limit yang dikonfigurasi (`GEMINI_DAILY_LIMIT`).
  Angka = estimasi lokal, bukan resmi dari Google. Limit free tier berubah-ubah → dibuat konfigurabel.
- **Start/Stop = sambung/putus koneksi Baileys di dalam proses**, BUKAN mematikan proses Node
  (kalau proses mati, dashboard ikut mati). Auth tersimpan di `data/baileys-auth` → START tak perlu
  scan QR ulang.
- **Hosting host-independent untuk desain ini.** Pemilihan provider (VPS lokal Jakarta / Contabo /
  Vultr / dll, atau perangkat sendiri) hanya memengaruhi langkah deploy, bukan kode. pm2 dipakai
  agar auto-restart & auto-start saat server reboot.

## Keputusan (hasil brainstorming)

| Topik | Keputusan |
|---|---|
| Arti Start/Stop | Putus/sambung koneksi WhatsApp (Baileys); proses & dashboard tetap hidup; tanpa scan QR ulang |
| Proteksi dashboard | Password sederhana (HTTP Basic Auth) dari `.env` |
| Monitor Gemini | Hitung lokal (request/hari + token), simpan ke file, reset harian, limit konfigurabel |
| Hosting | Host-independent; deploy via pm2; panduan untuk VPS murah/lokal; pilihan provider diserahkan user |
| Kontrol bot | In-process (endpoint start/stop), bukan shell-out ke pm2 |

## Non-Goals (YAGNI)

- Bukan multi-user/role; satu password admin saja.
- Tidak menampilkan grafik historis pemakaian; cukup angka hari ini.
- Tidak auto-provisioning VPS; panduan manual.
- Tidak menampilkan QR di web (scan pertama via `pm2 logs`/SSH); bisa jadi peningkatan nanti.

## Arsitektur

```
dashboard/index.html  ──(Basic Auth)──> Express (agents/whatsapp-agent/index.ts)
   pill status, tombol Start/Stop, meter Gemini        │
        ▲ SSE /events (+ event 'status')               ├─ GET  /status      → { bot, gemini }
        │                                               ├─ POST /control/start
        │                                               ├─ POST /control/stop
        │                                               └─ (middleware basicAuth)
        │                                                        │
   core/whatsapp-baileys.ts (lifecycle)        core/gemini-usage.ts (meter)
   start/stop/resume + state + intentionalStop   recordUsage()/getUsage(), persist data/gemini-usage.json
        │                                                        ▲
        └─ emit 'status' ke activity bus                hook di core/llm-client.ts (chat & vision)
```

## Komponen

### A. `core/whatsapp-baileys.ts` — kontrol siklus-hidup (refactor)
- State modul: `let botState: 'connected' | 'connecting' | 'disconnected'`, `let intentionalStop = false`,
  `let lastOnMessage` (disimpan agar bisa resume), `let connectedSince: string | null`.
- `startWhatsApp(onMessage)` — seperti sekarang; simpan `lastOnMessage = onMessage`; set state.
- `stopWhatsApp(): Promise<void>` — `intentionalStop = true`; `cancelAllReplies()`; `sock?.ev.removeAllListeners()`;
  `await sock?.logout?.().catch(()=>{})`? **TIDAK** — logout menghapus sesi (perlu QR ulang). Pakai
  `sock?.end(undefined)` / tutup koneksi tanpa logout. Set `botState='disconnected'`, `connectedSince=null`,
  emit status.
- `resumeWhatsApp(): Promise<void>` — kalau `lastOnMessage` ada: `intentionalStop=false`, panggil ulang
  alur koneksi (refactor inti koneksi ke fungsi privat `connect(onMessage)` yang dipakai start & resume).
- Handler `connection:'close'`: auto-reconnect **hanya jika** `!intentionalStop` (selain `loggedOut`).
- `connection:'open'`: `botState='connected'`, `connectedSince=now`, emit status.
- `getBotStatus(): { state, connectedSince }`.
- Saat status berubah → `emitActivity('system', 'Bot tersambung/terputus', {level})` untuk feed aktivitas.
  Pill status & meter di dashboard dibaca lewat polling `GET /status` (lihat C), bukan kanal SSE khusus.

### B. `core/gemini-usage.ts` — meter pemakaian (baru)
- State: `{ date: 'YYYY-MM-DD', requests: number, promptTokens: number, outputTokens: number }`.
- `recordUsage(usage?: { promptTokenCount?, candidatesTokenCount?, totalTokenCount? }): void` —
  kalau tanggal berganti, reset dulu; `requests++`; tambah token bila ada. Simpan ke
  `data/gemini-usage.json` (best-effort; dir `data/` sudah ada untuk baileys-auth).
- `getUsage(): { date, requests, promptTokens, outputTokens, limit, sisa }` — `limit` dari
  `config.geminiDailyLimit`; `sisa = max(0, limit - requests)`.
- Reset harian berbasis tanggal lokal server. Load dari file saat pertama dipakai (in-memory cache).
- Tidak melempar error (best-effort; monitoring tak boleh ganggu alur utama).

### C. `agents/whatsapp-agent/index.ts` — API kontrol + status
- Middleware `basicAuth` (lihat D) dipasang pada route sensitif.
- `GET /status` → `{ bot: getBotStatus(), gemini: getUsage() }`.
- `POST /control/start` → `await resumeWhatsApp()`; balas `{ ok, state }`.
- `POST /control/stop` → `await stopWhatsApp()`; balas `{ ok, state }`.
- Status live: tambah kanal di SSE `/events` — kirim event bertipe `status` saat berubah. Implementasi:
  fungsi `emitStatus()` di activity bus (atau event terpisah) yang dipush ke SSE. Sederhananya:
  saat status bot berubah, panggil `emitActivity('system', 'Bot <state>', {level})` (sudah tampil di feed)
  DAN dashboard polling `GET /status` tiap ~5 dtk untuk pill + meter (cukup, hindari kompleksitas SSE custom).
  → **Keputusan: polling `/status` tiap 5 dtk** (simpel, andal) untuk pill status & meter Gemini.

### D. Proteksi — `core/basic-auth.ts` (baru) atau middleware inline
- Middleware Express memeriksa header `Authorization: Basic`. Bandingkan dengan
  `config.dashboardUser` (default `admin`) + `config.dashboardPassword`.
- Jika `dashboardPassword` kosong → log peringatan keras saat start (`⚠️ DASHBOARD_PASSWORD kosong —
  dashboard TERBUKA`), dan (pilihan aman) tetap izinkan agar dev lokal jalan, tapi cetak peringatan.
- Lindungi: `/`, `/dashboard`, `/events`, `/status`, `/control/*`, `/assets` boleh terbuka (statis).
  `/health` & `/favicon.ico` tetap terbuka. Endpoint `/tasks/*` tetap pakai `X-Task-Secret` (tak diubah).

### E. `dashboard/index.html` — UI
- **Pill status** di header: 🟢 Tersambung / 🟡 Menyambung / 🔴 Terputus (dari `/status.bot.state`).
- **Tombol Start/Stop**: tampil sesuai state (Stop saat connected, Start saat disconnected). Klik →
  `POST /control/start|stop` (sertakan Basic Auth; browser sudah simpan kredensial setelah login).
  Beri konfirmasi sederhana saat Stop ("Yakin matikan bot?").
- **Meter Gemini**: bar "X / limit request hari ini" + teks token (`promptTokens`+`outputTokens`).
  Warna bar berubah saat mendekati limit (mis. >80% kuning, >95% merah).
- Polling `GET /status` tiap 5 dtk untuk memperbarui pill + meter. Feed aktivitas tetap via SSE.
- Tetap satu file HTML (pola sekarang); tambahkan elemen + sedikit JS fetch.

### F. Deploy 24/7 — `docs/DEPLOY-24-7.md` + `ecosystem.config.cjs`
- `ecosystem.config.cjs`: definisi pm2 (`name: 'kos-bot'`, `script: 'npm'`, `args: 'start'`, `cwd`,
  `env` minimal, `autorestart: true`, `max_restarts`, `time: true`).
- Panduan langkah (host apa pun):
  1. Provision VM (rekom: VPS lokal Jakarta / Contabo SG / Vultr SG; spek 1 vCPU/1GB cukup).
  2. Install Node 20+, `npm i -g pm2`.
  3. Copy project + `.env` (isi `DASHBOARD_PASSWORD`, `GEMINI_*`, `MANAGER_WA_NUMBER`, dll) +
     `config/serviceAccount.json`. (Auth Baileys akan dibuat saat scan QR pertama.)
  4. `npm ci` → `pm2 start ecosystem.config.cjs` → `pm2 logs kos-bot` untuk lihat & **scan QR sekali**.
  5. `pm2 save && pm2 startup` (auto-jalan saat server reboot).
  6. Buka `http://IP:3000/dashboard` (login password). Amankan port 3000 (firewall + password).
  7. Catatan ban-risk Baileys (sudah disadari); `DRY_RUN=false` saat siap produksi.

### Konfigurasi `.env` baru (ada default — fitur tetap jalan tanpa diisi)
| Var | Default | Makna |
|---|---|---|
| `DASHBOARD_USER` | `admin` | Username Basic Auth dashboard |
| `DASHBOARD_PASSWORD` | (kosong) | Password dashboard; kosong = dashboard terbuka + peringatan |
| `GEMINI_DAILY_LIMIT` | `200` | Batas request/hari untuk tampilan meter (estimasi, ubah sesuai tier) |

`core/config.ts` menambah `dashboardUser`, `dashboardPassword`, `geminiDailyLimit`.

## Penanganan Error
- `recordUsage`/persist file: best-effort, dibungkus try/catch, tak pernah melempar ke pemanggil LLM.
- `stopWhatsApp`/`resumeWhatsApp`: bungkus operasi socket dengan try/catch; selalu set state konsisten.
- Endpoint control: balas 500 + pesan kalau gagal; jangan biarkan exception menjatuhkan server.
- Basic Auth: balas 401 `WWW-Authenticate: Basic` saat salah/absen (browser munculkan dialog login).

## Rencana Testing (unit; Baileys/Express di-mock; clock+file di-inject)
1. `gemini-usage`: request pertama → requests=1; tanggal berganti → reset; token terjumlah; getUsage
   hitung `sisa = limit - requests`; persist/load dari file (pakai path sementara/tmp).
2. `basic-auth` middleware: tanpa header → 401; password salah → 401; benar → next(); password kosong →
   lolos + (opsional) tandai peringatan.
3. lifecycle state-machine: ekstрак logika ke fungsi murni bila perlu — `stopWhatsApp` set
   `intentionalStop=true` & state `disconnected`; handler close tidak reconnect saat `intentionalStop`;
   `getBotStatus` mencerminkan state. (Socket Baileys di-mock/di-stub.)
4. endpoint `/status`, `/control/start`, `/control/stop`: dengan auth benar → memanggil
   resume/stop (di-mock) & balas state; tanpa auth → 401.

## Berkas Terdampak
Baru: `core/gemini-usage.ts`, `core/basic-auth.ts`, `ecosystem.config.cjs`, `docs/DEPLOY-24-7.md`
(+ test untuk gemini-usage, basic-auth, dan endpoint/lifecycle).
Diubah: `core/whatsapp-baileys.ts` (lifecycle start/stop/resume + state + emit status),
`core/llm-client.ts` (hook `recordUsage` di chat & vision), `core/config.ts` (3 var baru),
`agents/whatsapp-agent/index.ts` (auth middleware + `/status` + `/control/*` + polling note),
`dashboard/index.html` (pill status, tombol Start/Stop, meter Gemini, polling).

## Catatan
Folder bukan git → spec disimpan sebagai berkas (tak di-commit). Bot saat ini sengaja dimatikan +
`DRY_RUN=true` selama development.
