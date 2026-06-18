# Kos Manager AI

Sistem multi-agent AI untuk mengelola kos otomatis 24 jam (WhatsApp + Claude + Firebase).
Lihat **[ROADMAP.md](./ROADMAP.md)** untuk rencana bertahap dan **[CLAUDE.md](./CLAUDE.md)**
untuk konteks teknis.

## Status
- ✅ **Fase 1** — Fondasi + WhatsApp Agent (gateway & routing)
- ✅ **Fase 2** — Admin Agent (verifikasi transfer via Claude Vision, billing, finance)
- ✅ **Fase 3** — Maintenance Agent (kategorisasi keluhan, jadwal cuci AC)
- ✅ **Fase 4** — Endpoint `/tasks/*` + n8n workflows + Follow-up Agent (pengingat keluhan + ACC)

Semua kode lolos `tsc --noEmit` & 14 unit test. Tes live tinggal colok kredensial
(ANTHROPIC_API_KEY, WhatsApp Cloud API, `config/serviceAccount.json`).

## 🖥️ Dashboard live (lihat agent bekerja langsung)
Jalankan server (`npm run dev`) lalu buka **http://localhost:3000/dashboard**.
Kamu akan melihat "kantor virtual" berisi 4 agent (Resepsionis, Bendahara, Teknisi,
Follow-up). Tiap agent **menyala & memunculkan gelembung bicara** saat bekerja, plus
feed aktivitas real-time di bawahnya. Berbasis Server-Sent Events (`/events`), tanpa
dependency tambahan, dan jalan walau `DRY_RUN=true` — jadi bisa langsung kamu tonton
sambil mengirim pesan tes ke `/webhook`.

> Catatan: dashboard ini menampilkan **operasional agent kos** (runtime). Berbeda dengan
> ekstensi *Pixel Agents* yang hanya memvisualkan sesi coding Claude Code via transkrip,
> bukan aplikasi ini.

## Setup
1. `npm install`
2. Salin `.env.example` → `.env`, isi kredensial (lihat di bawah).
3. (Opsional Firebase) Taruh service account di `config/serviceAccount.json`.
4. `npm run dev` — jalankan WhatsApp Agent (webhook server, port 3000).
5. `npm run webhook` — expose ngrok agar Meta bisa kirim webhook.

> **Mode dev tanpa kredensial:** set `DRY_RUN=true` di `.env`. Pesan WA hanya
> di-log ke console, tidak benar-benar dikirim. Tanpa `serviceAccount.json`,
> memory percakapan disimpan in-process (hilang saat restart). Cocok untuk
> mengembangkan & menguji logika sebelum semua API key siap.

## Kredensial yang dibutuhkan
| Variabel | Dari mana | Untuk |
|----------|-----------|-------|
| `ANTHROPIC_API_KEY` | console.anthropic.com | Otak agent (Claude) |
| `WA_PHONE_NUMBER_ID`, `WA_ACCESS_TOKEN`, `WA_VERIFY_TOKEN` | developers.facebook.com | WhatsApp Cloud API |
| `config/serviceAccount.json` | Firebase Console > Service accounts | Akses Firestore |
| `MANAGER_WA_NUMBER` | nomormu sendiri (62xxxx) | Notifikasi ke manager |

## Tes cepat (DRY_RUN)
```bash
npm run dev
# verifikasi webhook
curl "http://localhost:3000/webhook?hub.mode=subscribe&hub.verify_token=<WA_VERIFY_TOKEN>&hub.challenge=OK"
# simulasi pesan masuk
curl -X POST http://localhost:3000/webhook -H "Content-Type: application/json" \
  -d '{"entry":[{"changes":[{"value":{"messages":[{"from":"628123456789","type":"text","text":{"body":"kak AC kamar 3 tidak dingin"}}]}}]}]}'
```
