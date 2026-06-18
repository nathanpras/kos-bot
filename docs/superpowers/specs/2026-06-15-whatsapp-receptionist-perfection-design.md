# Spec — Penyempurnaan Resepsionis WhatsApp (sangat sempurna)

**Tanggal:** 2026-06-15
**Status:** Disetujui (desain) — menunggu review spec sebelum implementasi
**Lingkup fase ini:** HANYA WhatsApp Agent (resepsionis). Item lain (pencocokan
transfer Admin, Mamikos scraper, cleanup non-WA) = **fase berikutnya**, spec terpisah.

## 1. Tujuan & konteks

WhatsApp Agent adalah satu-satunya agent yang berhadapan langsung dengan penghuni.
Karena itu harus **sangat sempurna** pada 4 dimensi yang disepakati manager:

1. **Jawaban akurat & spesifik kos** — tahu info nyata (wifi, jam, aturan, rekening,
   alamat, fasilitas), tidak mengarang.
2. **Paham maksud super akurat** — klasifikasi niat berbasis LLM (bukan cuma kata kunci).
3. **Terasa manusiawi & personal** — kenal nama/kamar/status tagihan penghuni; tandai
   dibaca + indikator "mengetik"; kepribadian konsisten.
4. **Sangat tahan banting** — anti pesan dobel, tangani semua tipe pesan, pulih mulus
   saat Claude/WA error, percakapan panjang tetap nyambung.

Semua tetap menghormati `DRY_RUN` dan pola arsitektur yang ada (semua call Claude lewat
`core/llm-client.ts`, semua kirim WA lewat `core/messenger.ts`, dst).

### Akar masalah yang ditemukan saat eksplorasi
- `db.ts` tidak punya sumber info kos (FAQ/wifi/jam/rekening). System prompt resepsionis
  hanya berisi nada bicara → **pasti mengarang** detail kos. → butuh sumber data baru.
- `router.ts` murni heuristik kata kunci → salah arah pada kalimat ambigu.
- `index.ts` tidak membaca `message.id` → tidak ada de-duplikasi (Meta suka retry).
- Tipe pesan non-teks/foto jatuh diam-diam jadi teks kosong → balasan generik.
- Balasan umum tidak personal (tidak inject nama/kamar/tagihan penghuni).

## 2. Arsitektur — pipeline pesan masuk

`handleWebhook` memproses tiap pesan lewat tahap berikut (best-effort; satu pesan gagal
tidak menghentikan yang lain, webhook tidak pernah crash):

```
parseMessages(body)            // tangkap id, kind, text, image
  → dedup.seen(id)?            // skip kalau sudah pernah
  → markReadAndTyping(id)      // best-effort, lewati di DRY_RUN
  → penghuni = findPenghuniByPhone(from)   // konteks personal
  → intent = classifyIntent(text, hasImage, penghuni)  // fast-path + LLM
  → dispatch(intent):
       bukti_transfer → Admin (handleTransferProof) | minta foto kalau belum ada
       keluhan        → Maintenance (handleComplaint)
       tanya_tagihan  → jawab dari tagihan nyata penghuni
       tanya_umum /
       basa_basi /
       lainnya        → balas Claude + info kos + konteks penghuni
       (tipe pesan tak didukung) → balasan khusus & jelas
  → simpan memory (appendTurn) + emitActivity (dashboard)
```

## 3. Komponen (file & tanggung jawab)

### Baru
- **`core/dedup.ts`** — de-dup id pesan.
  - `markSeen(id: string): boolean` — return `true` kalau id BARU (belum pernah), `false`
    kalau duplikat. Implementasi: `Set` ber-batas (LRU sederhana, cap 2000; saat penuh,
    buang yang terlama). In-memory; cukup untuk menutup retry Meta (menit–jam).
  - Tanggung jawab tunggal, mudah dites tanpa I/O.

- **`core/kos-info.ts`** + **`config/kos-info.json`** — sumber fakta kos.
  - `kos-info.json` (template berisi contoh, diisi manager) — skema lihat §4.
  - `loadKosInfo(): KosInfo` — baca + validasi (Zod), cache. Kalau file tak ada/rusak →
    kembalikan objek kosong aman + log warning (tidak crash).
  - `kosInfoToPrompt(info, property?): string` — render jadi blok teks untuk system prompt.

- **`whatsapp-agent/billing-answer.ts`** — jawab pertanyaan tagihan.
  - `answerTagihan(penghuni): Promise<string>` — ambil tagihan belum-lunas penghuni,
    susun balasan ramah & akurat lewat Claude (data tagihan disuntik). Tanpa penghuni
    dikenal → arahkan sopan untuk sebut nama/kamar.

### Diubah
- **`core/messenger.ts`** — tambah `markReadAndTyping(messageId: string): Promise<void>`
  (POST ke endpoint messages dengan `status: read` + `typing_indicator`). Best-effort,
  swallow error, skip di `DRY_RUN`. Tidak mengubah `sendText` yang sudah ada.

- **`core/llm-client.ts`** — tambah `classify<T>(opts): Promise<T>` helper terstruktur
  (chat → JSON → divalidasi Zod oleh pemanggil), atau pemanggil pakai `chat()` + parse
  sendiri (ikuti pola `complaint-handler.ts`). Keputusan final saat planning; prinsip:
  **tidak menambah ketergantungan tool-use kalau pola JSON+Zod sudah cukup.**

- **`whatsapp-agent/router.ts`** — `classifyIntent(input): Promise<Intent>`.
  - **Fast-path** (tanpa LLM, hemat): foto + kata transfer / foto polos → `bukti_transfer`;
    kata kunci maintenance kuat → `keluhan`. (Pertahankan `routeMessage` lama sebagai
    fast-path + fallback bila LLM gagal.)
  - **LLM** untuk sisanya: kembalikan salah satu `Intent` (lihat enum) via JSON+Zod.
  - `Intent = 'bukti_transfer' | 'tanya_tagihan' | 'mau_bayar' | 'keluhan' | 'tanya_umum' | 'basa_basi' | 'lainnya'`.

- **`whatsapp-agent/personality.ts`** — `buildWhatsappSystemPrompt(ctx)` menerima konteks:
  blok info kos (dari `kos-info.ts`) + konteks penghuni (nama, kamar, status tagihan)
  bila ada. Tetap memuat nada dari `personalities.json`.

- **`whatsapp-agent/index.ts`** — pasang pipeline §2: `parseMessages` menangkap `id` &
  `kind`; `handleWebhook` panggil dedup → markRead/typing → identifikasi penghuni →
  `classifyIntent` → dispatch (termasuk cabang `tanya_tagihan` & tipe-pesan-tak-didukung).

## 4. Skema `config/kos-info.json` (template)

```json
{
  "wifi": { "ssid": "KOS-CONTOH", "password": "ganti-ini" },
  "jam": { "pagar_tutup": "23:00", "jam_tamu": "08:00-21:00", "jam_tenang": "22:00" },
  "rekening": [{ "bank": "BCA", "nomor": "1234567890", "atas_nama": "Nama Pemilik" }],
  "alamat": "Jl. Contoh No. 1, Kota",
  "fasilitas": ["Kamar mandi dalam", "AC", "Wifi", "Dapur bersama"],
  "aturan": ["Tamu lawan jenis tidak menginap", "Jaga kebersihan", "Bayar sebelum tgl 5"],
  "faq": [
    { "q": "Boleh bawa hewan?", "a": "Maaf, untuk saat ini belum boleh ya kak." }
  ],
  "catatan": "Info tambahan bebas untuk resepsionis."
}
```
- Divalidasi Zod; semua field opsional (template tidak lengkap tetap jalan).
- File ini **AI-owned** (bukan schema web app) → aman dibuat/diubah.

## 5. Detail per dimensi

**Akurasi:** semua jawaban `tanya_umum`/`basa_basi`/`lainnya` memuat blok info kos di
system prompt + aturan tegas "jangan mengarang; kalau info tidak ada di data, bilang akan
dicek ke pengelola". `tanya_tagihan` dijawab dari Firestore (angka nyata).

**Paham maksud:** fast-path kata kunci untuk kasus jelas (hemat token/latensi), LLM untuk
ambigu. Bila LLM gagal/timeout → fallback ke heuristik lama. Niat `mau_bayar` (niat bayar
tanpa foto) dibalas dengan ajakan kirim struk.

**Manusiawi:** `markReadAndTyping` sebelum proses; konteks penghuni (nama/kamar/tagihan)
disuntik → sapaan personal. Memory 12-turn menjaga nyambung.

**Tahan banting:** dedup id; `parseMessages` memetakan `kind`
(`text|image|audio|document|sticker|location|contacts|unknown`) → tipe tak didukung dapat
balasan khusus ("maaf kak, voice note belum bisa kami proses, ketik aja ya 🙏"); tiap call
eksternal dibungkus try/catch dengan fallback; webhook selalu balas 200 cepat (sudah ada).

## 6. Testing (vitest, tanpa kredensial)

- `dedup`: id sama → `markSeen` kedua = false; kapasitas/LRU berfungsi.
- `classifyIntent` fast-path: foto+“transfer”→`bukti_transfer`; “AC bocor”→`keluhan`;
  “wifi apa?”→`tanya_umum`; “tagihan berapa?”→`tanya_tagihan` (jalur LLM dimock).
- `parseMessages`: tiap tipe pesan terpetakan ke `kind` yang benar + ambil `id`.
- `kos-info`: load template valid; file hilang → objek aman; render prompt memuat field.
- `billing-answer`: penghuni dengan/ tanpa tagihan → balasan sesuai (Claude dimock).
- Semua test offline (mock `chat`/`vision`/Firestore), jalan via `npm test`.

## 7. Konfigurasi / env
- Tidak ada env baru wajib untuk fase ini (kos-info via file JSON).
- Manager mengisi `config/kos-info.json` dengan data asli (template disediakan).

## 8. Non-goals (fase ini)
- Pencocokan transfer pintar (Admin), Mamikos scraper, cleanup non-WA → fase berikutnya.
- Ringkasan/summarization memory panjang (12-turn dianggap cukup sekarang) — YAGNI.
- Knowledge base besar/RAG — cukup `kos-info.json` + FAQ.

## 9. Kriteria selesai
- Pesan dobel tidak menghasilkan balasan/record dobel.
- Resepsionis menjawab info kos dari `kos-info.json` (akurat), dan tagihan dari Firestore.
- Niat terklasifikasi benar pada kasus uji; tipe pesan non-teks dibalas rapi.
- Balasan personal saat penghuni dikenal.
- Semua unit test hijau; jalan di `DRY_RUN` tanpa kredensial.
