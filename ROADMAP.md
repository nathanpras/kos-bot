# ROADMAP — Kos Manager AI

Sistem multi-agent AI untuk mengelola kos otomatis 24 jam. Roadmap ini dikerjakan
**bertahap, satu per satu**. Setiap item dicentang setelah selesai & dites.

## Keputusan Arsitektur (sudah disepakati)

| Keputusan | Pilihan | Alasan |
|-----------|---------|--------|
| Database | **Firebase / Firestore** (bukan SQLite) | Pakai data yang sama dengan web app `kosmanager`. Satu sumber data, tanpa scraper/sinkronisasi. |
| Bahasa | **TypeScript** | Konsisten dengan web `kosmanager`, aman dengan tipe data & Zod. |
| Akses Firestore (backend) | **Firebase Admin SDK** (service account) | Backend service, bypass security rules dengan aman, tidak perlu anonymous auth. |
| AI | **Claude API** (`claude-sonnet-4-6`) + Claude Vision | Otak tiap agent + baca foto bukti transfer tanpa OCR tambahan. |
| Messaging | **WhatsApp Cloud API** (Meta) | Webhook masuk + REST kirim keluar. |
| Scheduler | **n8n** (Docker) | Cron billing tgl 1, AC tiap 2 bulan, pengingat keluhan harian. |

### Collection Firestore (dari web kosmanager — JANGAN ubah skema)
`kamar`, `penghuni`, `tagihan`, `pengeluaran`, `maintenance`, `properties`,
`kategori`, `tipe_kamar`, `log`, `settings`.
Tipe data lengkap ada di `kosmanager/src/types/index.ts` (referensi utama).
AI agent akan menambah field state percakapan di collection **baru** (`wa_memory`,
`wa_inbox_log`) agar tidak mengganggu skema web app.

---

## FASE 1 — Fondasi + WhatsApp Agent (gateway & routing)  ✅ SELESAI

Tujuan: pesan WA masuk → dibalas santai → dirouting ke agent yang tepat. Bisa dites pakai ngrok.

- [x] 1.1 Scaffold project: `package.json`, `tsconfig.json`, `.env.example`, `.gitignore`, `CLAUDE.md`
- [x] 1.2 `core/firebase.ts` — init Firebase Admin SDK + helper akses Firestore
- [x] 1.3 `core/logger.ts` — log berprefiks nama agent
- [x] 1.4 `core/llm-client.ts` — wrapper Claude API (teks + vision), error handling
- [x] 1.5 `core/messenger.ts` — kirim pesan WA keluar (REST), normalisasi nomor
- [x] 1.6 `core/memory.ts` — state percakapan per nomor WA (collection `wa_memory`)
- [x] 1.7 `config/personalities.json` — definisi karakter tiap agent
- [x] 1.8 `agents/whatsapp-agent/personality.ts` — system prompt resepsionis
- [x] 1.9 `agents/whatsapp-agent/router.ts` — deteksi niat (transfer / maintenance / umum)
- [x] 1.10 `agents/whatsapp-agent/index.ts` — webhook server (verify + terima pesan + balas)
- [x] 1.11 Test lokal (smoke test DRY_RUN: verify, routing, dispatch) ✓  — _ngrok + WA test number menunggu kredensial_

## FASE 2 — Admin Agent (bendahara)  ✅ SELESAI (kode), ⏳ tes live menunggu kredensial

- [x] 2.1 `transfer-verifier.ts` — Claude Vision ekstrak nominal/nama/bank/tanggal (Zod-validated)
- [x] 2.2 Cocokkan hasil dengan `tagihan` di Firestore → auto-lunas kalau nominal pas; ragu → eskalasi manager
- [x] 2.3 `billing.ts` — `sendBillingReminders()` (dipicu n8n tiap tgl 1 / CLI)
- [x] 2.4 `finance-report.ts` — rekap keuangan bulanan ke manager
- [x] 2.5 `escalateTunggakan()` — tunggakan > 5 hari ke manager
- [x] 2.6 Routing WhatsApp Agent → Admin Agent untuk bukti transfer (download media → Vision)
- [x] 2.7 Unit test logika matching + CLI `agents/admin-agent/cli.ts` untuk tes manual
- [ ] 2.8 Tes end-to-end nyata (perlu ANTHROPIC_API_KEY + WA + serviceAccount.json)
- [x] 2.9 (2026-06-16) Pencocokan diperluas: **bayar sebagian** auto-catat `kurang` + lapor manager, **pelunasan kumulatif**, **idempotensi** (`mungkinDuplikat`, cek tgl+jumlah_bayar). Kode unik di-drop (cocok persis). Unit test → 14 lolos.

## FASE 3 — Maintenance Agent (teknisi)  ✅ SELESAI (kode), ⏳ tes live menunggu kredensial

- [x] 3.1 `complaint-handler.ts` — kategorisasi keluhan (Claude + fallback heuristik), deteksi kamar
- [x] 3.2 Catat ke collection `maintenance` per kamar (status `open`, prioritas low/high)
- [x] 3.3 Notifikasi manager dengan detail kamar/masalah/tanggal + tulis ke `log`
- [x] 3.4 `schedule.ts` — `sendAcMaintenanceNotice()` (dipicu n8n tiap 2 bulan / CLI)
- [x] 3.5 Wiring WhatsApp Agent → Maintenance Agent + unit test (7 tes) + CLI
- [ ] 3.6 Tes end-to-end nyata (perlu kredensial)

## FASE 4 — Followup Agent + n8n Workflows  ✅ SELESAI (kode)

- [x] 4.0 Endpoint `/tasks/*` di server agent (dilindungi `X-Task-Secret`) — diuji 401/dispatch ✓
- [x] 4.1 `workflows/billing-reminder.json` — cron tgl 1 jam 08.00
- [x] 4.2 `workflows/ac-maintenance.json` — cron tiap 2 bulan
- [x] 4.3 `workflows/finance-report.json` (pengganti wa-webhook — pesan masuk langsung ke `/webhook`)
- [x] 4.4 ~~`marketing-agent`~~ → DIGANTI `followup-agent/` (2026-06-16): pengingat harian keluhan `maintenance` yang belum `selesai` ke owner + ACC via WA ("selesai N"/"acc kamar X") atau web app. File: reminder.ts/commands.ts/index.ts/cli.ts. Endpoint `/tasks/complaint-followup` + `workflows/complaint-followup.json` (cron harian 08.00).
- [x] 4.5 Mamikos scraper DIBATALKAN (kos selalu penuh): `marketing-agent` dihapus, dep `puppeteer` dilepas.
- [x] 4.6 `workflows/README.md` — cara impor & wiring ke n8n

## FASE 5 — Penyempurnaan & Cleanup  ✅ SELESAI (2026-06-16)

- [x] 5.1 DRY `stripFence` → `core/llm-json.ts` (dipakai router, transfer-verifier, complaint-handler)
- [x] 5.2 `prioritasOf` dipersempit ke `'low' | 'high'` (AI tak hasilkan `medium`); `AgentName` `marketing`→`followup`
- [x] 5.3 Spec & plan: `docs/superpowers/specs|plans/2026-06-15-phase2-admin-matching-and-followup-agent*`

---

## BONUS — Dashboard Live (operasional agent)  ✅ SELESAI

Karena ekstensi *Pixel Agents* hanya bisa memvisualkan sesi Claude Code (baca transkrip
JSONL), bukan aplikasi runtime ini, dibuat dashboard live sendiri yang menyatu di server agent.

- [x] `core/activity.ts` — event bus in-process + ring buffer + `maskPhone`
- [x] Instrumentasi semua agent memancarkan event di titik penting
- [x] Server: `GET /dashboard` (HTML) + `GET /events` (Server-Sent Events) + `/` redirect
- [x] `dashboard/index.html` — kantor pixel-style, 4 agent menyala saat bekerja + feed live
- [x] Diuji: SSE streaming jalan di DRY_RUN (pesan masuk → routing → handler → balas)

## Tes Live (perkakas siap)
- [x] `tools/preflight.ts` (`npm run preflight`) — cek ENV/Anthropic/Firebase/WhatsApp read-only; `--send` kirim 1 WA tes
- [x] `docs/LIVE-TEST.md` — panduan langkah-demi-langkah (kredensial → ngrok/webhook → alur penuh → n8n)
- [ ] Eksekusi tes live end-to-end (menunggu kredensial diisi user)

## Yang perlu kamu siapkan (kredensial)
1. **Anthropic API Key** — console.anthropic.com → isi `ANTHROPIC_API_KEY`
2. **WhatsApp Cloud API** — developers.facebook.com → `WA_PHONE_NUMBER_ID`, `WA_ACCESS_TOKEN`, `WA_VERIFY_TOKEN`
3. **Firebase Service Account** — Firebase Console > Project Settings > Service accounts >
   Generate new private key → simpan sebagai `config/serviceAccount.json` (JANGAN commit)
4. **ngrok** — expose webhook saat development
5. **Docker Desktop** — untuk n8n (Fase 4)

> Catatan: Kode ditulis supaya **bisa jalan & dites tanpa kredensial penuh** sebisa mungkin
> (mode dev/mock), jadi pengembangan tidak terblokir menunggu semua API key.
