# Deploy Kos-Bot 24/7 (pm2)

Bot ini perlu host yang **nyala terus** (kalau komputer/host mati, bot berhenti). pm2 dipakai agar
bot auto-restart kalau crash dan auto-jalan lagi saat server reboot.

## Pilih host (murah)

Beban bot sangat ringan — **1 vCPU / 1GB RAM sudah cukup**. Pilihan:

| Pilihan | Perkiraan | Catatan |
|---|---|---|
| VPS lokal Jakarta (Biznet Gio / IDCloudHost / Domainesia) | ~Rp50-100rb/bln | Latency terendah ke Indonesia, **bayar lokal tanpa kartu kredit asing** |
| Contabo Singapore | ~€5/bln | Spek besar (RAM lega), agak oversold, butuh kartu |
| Vultr / DigitalOcean Singapore | ~$5/bln | Andal, banyak tutorial, butuh kartu/PayPal |
| Oracle Cloud "Always Free" | Rp0 | Gratis selamanya, butuh kartu utk verifikasi (tak ditagih) |
| Hetzner (EU) | €3.79/bln | Price/perf terbaik, tapi latency EU |
| Perangkat sendiri (HP Android/Termux, mini-PC) | Rp0 | Gantung listrik & internet rumah/kos |

> Catatan: Baileys melanggar ToS WhatsApp (risiko nomor diblokir) — sudah disadari.

## Langkah (VPS Ubuntu 22.04+)

1. **Provision VM**, catat IP publik. Login via SSH.

2. **Install Node 20+ & pm2:**
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
   sudo apt-get install -y nodejs
   sudo npm i -g pm2
   ```

3. **Copy project ke server** (scp/rsync, atau `git clone` kalau sudah di git). Yang WAJIB ada:
   - `.env` — isi minimal:
     - `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-2.5-flash`
     - `MANAGER_WA_NUMBER` (nomor owner, format 62xxx)
     - `DASHBOARD_PASSWORD` (**WAJIB diisi** sebelum publik!), opsional `DASHBOARD_USER` (default `admin`)
     - `GEMINI_DAILY_LIMIT` (default 200; samakan dgn limit tier-mu)
     - `DRY_RUN=false` (saat produksi — supaya pesan benar-benar dikirim)
   - `config/serviceAccount.json` (kredensial Firebase Admin).
   - (folder `data/baileys-auth` TIDAK perlu dibawa — dibuat otomatis saat scan QR pertama.)

4. **Install dependency:**
   ```bash
   cd /path/ke/kos-manager-ai
   npm ci
   ```

5. **Jalankan & scan QR (sekali):**
   ```bash
   pm2 start ecosystem.config.cjs
   pm2 logs kos-bot
   ```
   QR akan muncul di log → buka WhatsApp di HP kos → Settings → Linked Devices → Link a Device → scan.
   Setelah "WhatsApp tersambung ✅", auth tersimpan di `data/baileys-auth` (tak perlu scan lagi).

6. **Persisten saat reboot:**
   ```bash
   pm2 save
   pm2 startup       # jalankan perintah `sudo ...` yang ditampilkannya
   ```

7. **Buka dashboard:** `http://IP_SERVER:3000/dashboard` → login (user `admin` / password dari `.env`).
   Dari sini bisa **Start/Stop bot** dan lihat **meter pemakaian Gemini** — tanpa perlu SSH.

8. **Keamanan:**
   - WAJIB set `DASHBOARD_PASSWORD` (kalau kosong, dashboard terbuka untuk siapa saja).
   - Firewall: buka hanya port yang perlu, mis.:
     ```bash
     sudo ufw allow 22
     sudo ufw allow 3000
     sudo ufw enable
     ```
   - Untuk HTTPS + domain, pertimbangkan reverse-proxy (nginx/Caddy) di depan port 3000.

## Operasional sehari-hari

- Lihat log: `pm2 logs kos-bot` · Status proses: `pm2 status` · Restart: `pm2 restart kos-bot`
- **Start/Stop bot** (sambung/putus WhatsApp): pakai tombol di dashboard — proses pm2 tetap jalan.
- Update kode: copy file baru → `npm ci` (kalau dependency berubah) → `pm2 restart kos-bot`.
- Kalau WhatsApp logout (jarang): hapus `data/baileys-auth`, `pm2 restart kos-bot`, scan QR lagi.
