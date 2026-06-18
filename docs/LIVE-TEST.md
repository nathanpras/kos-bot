# Panduan Tes Live — Kos Manager AI

Langkah mengubah sistem dari mode dev (DRY_RUN) ke uji coba nyata dengan WhatsApp,
Claude, dan Firebase betulan. Kerjakan **berurutan**; di tiap tahap jalankan
`npm run preflight` untuk memastikan hijau sebelum lanjut.

> Alat bantu: `npm run preflight` mengecek 4 koneksi (ENV, Anthropic, Firebase, WhatsApp)
> secara **read-only** (tidak mengirim WA). Tambah `--send` untuk benar-benar mengirim 1
> pesan tes ke nomor manager (butuh `DRY_RUN=false`).

---

## 0. Persiapan `.env`
Salin `.env.example` → `.env` (kalau belum), lalu isi nilai aslinya tahap demi tahap di bawah.
Selama menyiapkan, biarkan `DRY_RUN=true` supaya tidak ada pesan terkirim tak sengaja.

```
cp .env.example .env   # kalau belum ada
npm run preflight      # lihat apa yang masih kosong/gagal
```

---

## 1. Anthropic (otak agent)
1. Buka https://console.anthropic.com → API Keys → buat key.
2. Isi `ANTHROPIC_API_KEY=sk-ant-...` di `.env`.
3. Verifikasi: `npm run preflight` → baris **Anthropic** harus ✅ ("model menjawab: pong").

## 2. Firebase (data kos — SHARED dengan web kosmanager)
1. Firebase Console → Project Settings → **Service accounts** → *Generate new private key*.
2. Simpan file JSON sebagai `config/serviceAccount.json` (JANGAN commit — sudah di `.gitignore`).
3. Pastikan `FIREBASE_PROJECT_ID` di `.env` cocok dengan project web app.
4. Verifikasi: `npm run preflight` → baris **Firebase** ✅ menampilkan jumlah dokumen
   (`kamar=…, penghuni=…, tagihan=…`). Kalau jumlahnya masuk akal, koneksi data benar.

> ⚠️ Ini Firestore PRODUKSI yang dipakai web app. Selama uji coba, biarkan `DRY_RUN=true`
> dulu agar agent tidak menulis perubahan (mis. menandai tagihan lunas) ke data nyata
> sebelum kamu yakin. (Catatan: penulisan dikontrol di kode handler, bukan oleh DRY_RUN —
> DRY_RUN hanya menahan pengiriman WA. Uji di jam sepi & pantau collection `log`.)

## 3. WhatsApp Cloud API (Meta)
1. https://developers.facebook.com → buat App → tambah produk **WhatsApp**.
2. Catat **Phone number ID** dan **temporary access token** (atau buat token permanen via System User).
3. Isi `.env`: `WA_PHONE_NUMBER_ID`, `WA_ACCESS_TOKEN`, dan `WA_VERIFY_TOKEN` (string bebas buatan sendiri).
4. Verifikasi token (read-only): `npm run preflight` → baris **WhatsApp** ✅ menampilkan nomor & nama terverifikasi.

## 4. Hubungkan webhook (ngrok + Meta)
1. Jalankan server agent: `npm run dev` (port 3000).
2. Di terminal lain expose: `npm run webhook` (atau `ngrok http 3000`) → salin URL `https://xxxx.ngrok-free.app`.
3. Meta App → WhatsApp → Configuration → **Callback URL** = `https://xxxx.ngrok-free.app/webhook`,
   **Verify token** = nilai `WA_VERIFY_TOKEN`. Klik *Verify and save*.
   - Log server harus muncul: `Webhook terverifikasi oleh Meta`.
4. Subscribe field **messages** di Webhooks.

## 5. Tes kirim nyata (1 pesan)
Hanya setelah tahap 1–4 hijau:
```
# sementara di .env: DRY_RUN=false
npm run preflight -- --send      # kirim 1 pesan tes ke MANAGER_WA_NUMBER
```
Cek WA manager — kalau pesan masuk, jalur keluar (outbound) sudah jalan.

## 6. Tes alur penuh (inbound → balas)
Dengan `DRY_RUN=false` dan server `npm run dev` jalan, dari HP lain kirim WA ke nomor bisnis:
- "halo, mau tanya kamar" → resepsionis balas pakai data `kos-info.json`.
- Kirim **foto bukti transfer** → Admin Agent baca via Vision, cocokkan ke `tagihan`.
- "ac kamar 3 bocor" → Maintenance Agent catat keluhan + notif manager.
- Buka `http://localhost:3000/dashboard` → lihat agent menyala & feed live.

## 7. Tugas terjadwal (n8n / manual)
Endpoint `/tasks/*` dilindungi header `X-Task-Secret` (= `TASK_SECRET` di `.env`). Tes manual:
```
curl -X POST http://localhost:3000/tasks/billing-reminder \
  -H "X-Task-Secret: <TASK_SECRET>" -H "Content-Type: application/json" -d '{}'
```
Untuk otomasi cron, impor file di `workflows/*.json` ke n8n (lihat `workflows/README.md`).

---

## Checklist ringkas
- [ ] `.env` terisi (preflight: ENV ✅)
- [ ] Anthropic ✅
- [ ] Firebase ✅ (jumlah dokumen masuk akal)
- [ ] WhatsApp ✅ (metadata nomor benar)
- [ ] Webhook terverifikasi Meta + subscribe `messages`
- [ ] `--send` sampai ke WA manager
- [ ] Alur inbound (tanya / bukti transfer / keluhan) berjalan
- [ ] Dashboard live menampilkan aktivitas
- [ ] Endpoint `/tasks/*` merespons dengan secret benar

> Setelah puas, kembalikan `DRY_RUN` sesuai kebutuhan operasional. Jangan pernah commit
> `.env` atau `config/serviceAccount.json`.
