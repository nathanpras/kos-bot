# Setup Gratis — Go-Live Tanpa Biaya (atau ≈ $0)

Checklist mengaktifkan Kos Manager AI memakai tier gratis tiap layanan.
Target: **performa penuh, biaya nyaris nol** untuk kos skala kecil.
Otak AI memakai **Google Gemini 2.5 Flash** (tier gratis, ~250 panggilan/hari) —
dipilih karena akurasi setara untuk balas chat & sangat kuat di Vision (baca struk),
tanpa biaya untuk kos kecil (22 kamar aman di bawah batas).

> Update terakhir: Juni 2026. Harga/limit bisa berubah — cek halaman resmi.

---

## 1. Google Gemini API — GRATIS (tanpa kartu) ✅ SUDAH AKTIF
- [x] Ambil key di https://aistudio.google.com/apikey → Create API key → salin.
- [x] `.env`: `GEMINI_API_KEY=...` + `GEMINI_MODEL=gemini-2.5-flash`.
- [x] Verifikasi: `npm run preflight` → baris **Gemini** ✅ ("model menjawab: pong").
- Tier gratis: ~250 panggilan/hari (cukup untuk 22 kamar). Vision (baca struk) termasuk.
- ⚠️ Privasi: di tier gratis, data **bisa dipakai Google untuk training**. Kalau nanti
  mau privat, naik ke Gemini Flash bayar ($0.15/$0.60 per 1jt token, ~$5 tahan ~11 bulan) —
  cukup ganti key, kode tidak berubah.
- Catatan: kalau dapat error 429 "prepayment credits depleted", artinya key-mu nempel ke
  Google Cloud project yang billing prepay-nya aktif & $0. Bikin key baru di **project tanpa billing**.

## 2. WhatsApp Cloud API — $0 untuk pemakaian kos
- [ ] https://developers.facebook.com → Create App → tipe **Business** → tambah produk **WhatsApp**.
- [ ] Pakai **nomor test gratis** dari Meta (gratis kirim ke maks **5 nomor** terverifikasi OTP).
- [ ] Salin ke `.env`: `WA_PHONE_NUMBER_ID`, `WA_ACCESS_TOKEN`.
- [ ] `WA_VERIFY_TOKEN`: isi string bebas (mis. `kosku123`) — harus sama saat daftar webhook.
- Catatan biaya: pesan **dimulai penghuni** (service conversation) **GRATIS tanpa batas**.
  Agent kebanyakan *membalas* → $0. Hanya broadcast/template yang kamu mulai duluan yang berbayar — hindari.

## 3. Firebase Firestore — $0, tetap di Spark
- [ ] https://console.firebase.google.com → buat/pakai project `kos-manager-93c43`.
- [ ] **Tetap di plan Spark (gratis)** — jangan upgrade ke Blaze (tanpa kartu = mustahil kena tagihan).
- [ ] Project Settings → **Service accounts** → Generate new private key →
      simpan sebagai `config/serviceAccount.json` (sudah di-`.gitignore`).
- [ ] `.env`: `GOOGLE_APPLICATION_CREDENTIALS=./config/serviceAccount.json`, `FIREBASE_PROJECT_ID=kos-manager-93c43`.
- Limit gratis: 50.000 read/hari, 20.000 write/hari, 1GB storage — jauh lebih dari cukup.

## 4. Tunnel webhook — Cloudflare Tunnel (gratis, lebih baik dari ngrok)
- [ ] Install `cloudflared`:
      - Windows: `winget install --id Cloudflare.cloudflared`
      - atau unduh dari https://github.com/cloudflare/cloudflared/releases
- [ ] Jalankan: `npm run tunnel` (atau `cloudflared tunnel --url http://localhost:3000`).
- [ ] Salin URL `https://xxxx.trycloudflare.com` → daftarkan sebagai Callback URL webhook di Meta,
      path `/webhook`, verify token = `WA_VERIFY_TOKEN`.
- Kenapa Cloudflare: **gratis tanpa batas bandwidth**, tanpa halaman warning.
  (ngrok free kini terbatas: sesi 2 jam + URL acak — `npm run webhook` masih ada bila perlu.)

## 5. n8n (Fase 4, opsional) — $0 self-host
- [ ] Jalankan n8n via Docker (gratis): `docker run -it --rm -p 5678:5678 n8nio/n8n`
- [ ] Import file JSON dari folder `workflows/`.
- [ ] `.env`: `N8N_WEBHOOK_URL=http://localhost:5678`, `TASK_SECRET=<string acak panjang>`.

---

## Urutan uji cepat (DRY_RUN dulu, tanpa kirim WA beneran)
1. `npm install`
2. Isi `.env` minimal `ANTHROPIC_API_KEY` (sisanya boleh menyusul; `DRY_RUN=true`).
3. `npm run dev` → buka http://localhost:3000/dashboard
4. Tes webhook lokal:
   ```bash
   curl -X POST http://localhost:3000/webhook -H "Content-Type: application/json" \
     -d '{"entry":[{"changes":[{"value":{"messages":[{"from":"628123456789","type":"text","text":{"body":"kak AC kamar 3 tidak dingin"}}]}}]}]}'
   ```
5. Setelah lancar → isi kredensial WA + Firebase, set `DRY_RUN=false`, jalankan `npm run tunnel`.

## Estimasi biaya bulanan (kos kecil)
| Layanan | Biaya |
|---------|-------|
| WhatsApp (service convo) | $0 |
| Firebase Spark | $0 |
| Cloudflare Tunnel | $0 |
| n8n self-host | $0 |
| Gemini 2.5 Flash (tier gratis) | $0 (≤250 panggilan/hari) |
| **Total** | **≈ $0** untuk kos kecil |
