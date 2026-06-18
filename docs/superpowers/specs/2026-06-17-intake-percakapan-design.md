# Spec: Intake Percakapan Manusiawi (WhatsApp Agent)

Tanggal: 2026-06-17
Status: Disetujui (menunggu review tertulis)

## Masalah

Perilaku bot saat ini terlalu "robot" dan prematur:

1. **Lapor prematur.** Begitu intent terdeteksi `keluhan`, `handle.ts` → `handleMaintenance`
   langsung kirim empati + `handleComplaint` mencatat record & notif owner saat itu juga —
   walau kamar/detail belum jelas. Akibatnya owner sering disuruh "cek manual" untuk keluhan
   yang sebenarnya bisa diulik dulu.
2. **Tidak ada tahap "ngulik".** Penghuni jarang langsung to-the-point ("kak kamar saya ada
   masalah", "koh AC aku tolong"). Bot harus menanyakan detail secukupnya sampai masalah jelas,
   baru lapor owner.
3. **Balas per-bubble.** Penghuni sering kirim beberapa bubble beruntun. Bot membalas satu-satu
   (atau tumpang tindih), bukan menunggu selesai lalu menjawab sekali.
4. **Balasan instan & lebay.** Pola sangat "bot" (risiko banned) dan bahasanya terlalu dramatis
   ("Aduh, maaf ya kak atas ketidaknyamanannya 🙏 ...").

Berlaku untuk **semua tipe** kebutuhan (keluhan, tanya tagihan, mau bayar, tanya umum), bukan
hanya keluhan kamar.

## Tujuan & Kriteria Sukses

- Bot **menggabungkan** beberapa bubble beruntun menjadi satu konteks, lalu **membalas sekali**.
  Tidak pernah membalas per-bubble.
- Bot **mengulik secukupnya** (sepintar mungkin, tidak bertele-tele) sampai mendapat kesimpulan
  jelas, baru menjalankan efek samping (catat record + lapor owner).
- Bot **mengenali kamar/identitas** dari nama kontak ("B2 Heni" → kamar B2) atau data penghuni;
  kalau dua-duanya gagal, **bertanya** kamarnya.
- Balasan **tertunda manusiawi** (~30–60 dtk) dengan indikator "mengetik", untuk mengurangi
  risiko terdeteksi bot/banned.
- Persona **tidak lebay** (emoji & drama diturunkan).
- Owner **hanya** dinotifikasi saat kesimpulan sudah jelas & memang butuh tindakan owner. Pesan
  "cek manual" hanya untuk kegagalan sistem sungguhan.

## Non-Goals (YAGNI)

- Tidak membangun framework agent generik. Cukup satu orkestrator intake + buffer.
- Tidak mengubah skema Firestore web app.
- Tidak menambah antrian/worker eksternal; cukup timer in-process.

## Keputusan Desain (hasil brainstorming)

| Topik | Keputusan |
|---|---|
| Mesin intake | **Hybrid**: LLM mengekstrak & memutuskan tiap giliran, dengan rem aturan. Setel "sepintar mungkin": infer dulu, bertanya hanya kalau perlu. |
| Maks pertanyaan lanjutan | **2** per topik terbuka. Mentok → simpulkan apa adanya, tandai `perlu_konfirmasi`. |
| Pesan beruntun | **Debounce + gabung**: jendela diam ~12 dtk; bubble baru me-reset; gabung jadi satu konteks; balas sekali. |
| Jeda balasan | Acak **~30–60 dtk**; "mengetik" hanya ~5–8 dtk terakhir. Bubble baru saat menunggu → batalkan, balik ke buffer. |
| Resolusi kamar | (1) `contact.name` (parse token kamar di depan) → (2) `findPenghuniByPhone` → (3) tanya. |
| Lapor owner | Hanya saat `cukup=true` & `butuh_owner=true`, ringkasan rapi. |
| Persona | Emoji minimal, tanpa drama. |

## Arsitektur

Orkestrator intake terpisah di atas handler domain yang sudah ada. Transport hanya buffering;
`handle.ts` jadi tipis; handler domain (`maintenance`/`admin`/`billing-answer`) dipakai **hanya
untuk efek samping** (catat record + notif owner) saat kesimpulan sudah jelas.

```
Baileys upsert ──> contacts sync (core/contacts.ts: map jid -> nama kontak)
       │
       ▼
core/conversation-buffer.ts  (debounce per-`from`, gabung bubble)
       │  (saat hening: kirim {from, bubbles[], id terakhir})
       ▼
agents/whatsapp-agent/handle.ts  (tipis: dedup, resolve identitas, panggil intake)
       │
       ▼
agents/whatsapp-agent/intake.ts  (orkestrator hybrid + state per percakapan)
   ├─ resolveIdentity(from): {kamar, nama, penghuni}  (contacts -> db -> null)
   ├─ LLM "resepsionis" -> {cukup, balasan_penghuni, kesimpulan?, butuh_owner}
   ├─ guardrail: maks 2 pertanyaan/topik
   ├─ cukup=false -> jadwalkan balasan (pertanyaan) via timing manusiawi
   └─ cukup=true  -> efek samping (maintenance/admin/...) + balasan penutup
       │
       ▼
core/reply-scheduler.ts (jeda acak 30–60 dtk + typing, batal jika ada bubble baru)
```

### Komponen & tanggung jawab

**`core/contacts.ts`** (baru)
- Simpan map `key -> nama` dari event Baileys (`contacts.upsert`/`contacts.update`/`messaging-history.set`).
  `Contact` punya `id`, `lid`, dan `phoneNumber` → index nama (`Contact.name`, address-book owner)
  di bawah ketiga kunci (lokal-part dari masing-masing) supaya lookup jalan baik `from` berupa LID
  maupun nomor. Abaikan `notify`/pushName (itu nama yang diset penghuni sendiri, tidak andal untuk kamar).
- `contactName(from): string | undefined` — cocokkan `from` (atau jid `@lid`/`@s.whatsapp.net`-nya).
- `parseKamar(nama): string | null` — ambil token kamar di depan, mis. `^([A-Za-z]?\d{1,3}[A-Za-z]?)\b`
  → "B2 Heni" => "B2", "23 Raffles" => "23". Tidak match → null.

**`core/conversation-buffer.ts`** (baru)
- State per `from`: `{ bubbles: string[], lastId: string, quietTimer }`.
- `pushBubble(from, text, id)` — tambah ke buffer, reset `quietTimer` (≈12 dtk).
- Saat hening → panggil `onFlush({ from, text: bubbles.join('\n'), lastId })` lalu bersihkan buffer.
- Non-teks (foto bukti, dll) **tidak** di-debounce (bypass → langsung diproses) supaya alur bukti
  transfer tidak melambat. (Detail di "Tipe non-teks".)
- Test pakai fake timers; window dari config.

**`core/reply-scheduler.ts`** (baru)
- `scheduleReply(jid, text, { onCancelled })` — tunggu jeda acak (config), tampilkan "mengetik"
  di ~5–8 dtk terakhir, lalu `sendText`. Simpan timer per `jid`.
- `cancelReply(jid)` — dipanggil saat ada bubble baru; balasan tertunda dibatalkan & konteks
  balik ke buffer untuk dievaluasi ulang.
- DRY_RUN / NODE_ENV=test → jeda di-skip (kirim/await langsung) agar dev & test cepat.

**`agents/whatsapp-agent/intake.ts`** (baru — otak)
- State per `from`: `{ topic: Intent|null, probeCount: number }` (selain buffer/timer yang di modul lain).
- `resolveIdentity(from)`: `contactName(from)`→`parseKamar` → kalau null, `findPenghuniByPhone(from)`
  → `{ kamar, nama, penghuni }` (kamar bisa null).
- Panggil LLM "resepsionis" dengan: ringkasan identitas/kamar diketahui, riwayat percakapan
  (dari `getMemory`), gabungan bubble terbaru, dan tipe kebutuhan (hasil `classifyIntent`).
- Kontrak JSON balikan LLM (divalidasi Zod):
  ```json
  {
    "cukup": true,
    "balasan_penghuni": "teks yang dikirim ke penghuni sekarang (pertanyaan ATAU penutup)",
    "butuh_owner": true,
    "kesimpulan": {
      "tipe": "keluhan|tagihan|bayar|umum|lainnya",
      "kamar": "B2 | null",
      "ringkasan": "AC kamar B2 tidak dingin sejak 2 hari",
      "kategori": "ringan|berat|null"
    }
  }
  ```
  Saat `cukup=false`, `kesimpulan` boleh null dan `balasan_penghuni` berisi **satu** pertanyaan
  paling penting. Saat kamar belum diketahui & tak terinfer, pertanyaan kamar diprioritaskan.
- **Guardrail:** kalau `probeCount >= 2` paksa `cukup=true` (kesimpulan apa adanya, tandai
  `perlu_konfirmasi` di catatan owner). `probeCount` bertambah tiap mengirim pertanyaan, reset
  saat topik disimpulkan.
- `cukup=false` → `scheduleReply(jid, balasan_penghuni)`, `probeCount++`.
- `cukup=true` → jalankan efek samping sesuai `tipe`:
  - `keluhan` → `handleComplaint({ phone, kamar, ringkasan, kategori, perluKonfirmasi })`
    (di-refactor agar menerima hasil yang sudah jadi, tidak mengklasifikasi ulang).
  - `tagihan` → `answerTagihan(penghuni)` (sudah ada).
  - lainnya → handler terkait / `handleGeneral`.
  Lalu `scheduleReply(jid, balasan_penghuni)` sebagai penutup; reset state topik.

**`agents/whatsapp-agent/handle.ts`** (diubah — tipis)
- Tetap: dedup (`markSeen` per id), `emitActivity`, mark read.
- Mark read boleh segera; **typing** dipindah ke `reply-scheduler` (muncul sebelum kirim).
- Alur teks: serahkan ke `conversation-buffer`; pada flush → `intake.handle(...)`.
- Foto/non-teks: bypass buffer (lihat di bawah).
- Pesan dari nomor manager tetap lewat `handleManagerMessage` lebih dulu (tanpa jeda).

**`agents/maintenance-agent/index.ts`** (diubah)
- Pisahkan "catat + notif owner" dari klasifikasi. `handleComplaint` menerima
  `{ phone, kamar, ringkasan, kategori, perluKonfirmasi }` yang sudah disimpulkan intake,
  membuat record `maintenance`, dan notif owner dengan format rapi. Tidak ada notif "cek manual"
  kecuali gagal tulis DB sungguhan. `classifyComplaint` lama tetap ada sebagai util fallback.

**`core/whatsapp-baileys.ts`** (diubah)
- Daftarkan listener contacts → `core/contacts.ts`.
- Pada `messages.upsert` teks: alih-alih `onMessage` langsung, panggil
  `conversationBuffer.pushBubble`. (onMessage tetap dipakai untuk non-teks/bypass.)
- `rememberReplyJid` tetap seperti perbaikan LID sebelumnya.

### Konfigurasi (.env, ada default — fitur tetap jalan tanpa diisi)

| Var | Default | Makna |
|---|---|---|
| `INTAKE_QUIET_MS` | `12000` | Jendela diam debounce sebelum gabung bubble. |
| `REPLY_DELAY_MIN_MS` | `30000` | Batas bawah jeda balasan. |
| `REPLY_DELAY_MAX_MS` | `60000` | Batas atas jeda balasan. |
| `INTAKE_MAX_PROBES` | `2` | Maks pertanyaan lanjutan per topik. |

DRY_RUN=true atau NODE_ENV=test → semua jeda di-skip.

## Alur Data (contoh dari user)

Penghuni "B2 Heni" kirim 3 bubble: "Mlem koh, ... AC udah gak dingin 😭" / "Ac aku tolong" /
"Iyah koh, capek komplen mulu soal AC".

1. Tiga bubble masuk dalam <12 dtk → buffer reset tiap bubble → tidak ada balasan dulu.
2. Hening → gabung: "Mlem koh ... / Ac aku tolong / Iyah koh ...".
3. `resolveIdentity`: `contact.name` = "B2 Heni" → kamar "B2", nama "Heni".
4. LLM: kamar sudah diketahui (B2), masalah jelas (AC tidak dingin, berulang) → `cukup=true`,
   `kategori=berat`, `butuh_owner=true`, `balasan_penghuni` = penutup singkat.
5. Efek samping: `handleComplaint` catat record + notif owner:
   `🔴 Keluhan (berat) — Kamar B2 (Heni): AC tidak dingin, berulang ~2 hari. Via WA ...`.
6. `scheduleReply` tunggu ~30–60 dtk (typing di akhir) → kirim sekali:
   "Siap kak, AC kamar B2 ya. Aku teruskan ke teknisi sekarang."

Kalau kontak TIDAK bernama kamar dan nomor tak ada di data: langkah 4 → `cukup=false`,
`balasan_penghuni` = "Oke kak. Ini dari kamar nomor berapa ya?" (probeCount=1). Setelah dijawab →
disimpulkan & dilaporkan.

## Tipe non-teks (foto bukti transfer, dll)

- Foto/sticker/dokumen **bypass** debounce: langsung diproses seperti sekarang (alur bukti
  transfer tetap cepat), tapi balasan tetap lewat `reply-scheduler` (jeda + typing) agar pola
  tetap manusiawi. Jika ada teks menyusul setelah foto, masuk buffer normal.

## Penanganan Error

- LLM gagal/parse error → fallback: kalau kamar diketahui & ada kata kunci maintenance, simpulkan
  keluhan via heuristik lama; selain itu kirim satu pertanyaan klarifikasi generik. Tidak crash,
  tidak spam owner.
- Gagal tulis DB saat efek samping → baru kirim notif "cek manual" ke owner (kegagalan sistem
  sungguhan), sekali.
- Timer dibersihkan saat koneksi putus/restart agar tak ada balasan "hantu".

## Rencana Testing (unit, LLM dimock, fake timers)

1. `parseKamar`: "B2 Heni"→"B2", "23 Raffles"→"23", "Heni"→null, "Pak RT"→null.
2. `contacts`: lookup cocok via jid `@lid` dan `@s.whatsapp.net`.
3. `conversation-buffer`: 3 bubble dalam window → satu flush dengan teks tergabung; bubble setelah
   window → flush kedua.
4. `reply-scheduler`: balasan terkirim setelah jeda; `cancelReply` membatalkan; DRY_RUN skip jeda.
5. `intake` guardrail: dipaksa `cukup=true` setelah 2 pertanyaan; kamar null → pertanyaan kamar
   diprioritaskan; kamar diketahui + masalah jelas → langsung simpulkan & panggil `handleComplaint`
   sekali.
6. `handleComplaint` (refactor): menerima kesimpulan jadi → buat record + notif sekali; gagal DB →
   notif "cek manual" sekali.

## Berkas Terdampak

Baru: `core/contacts.ts`, `core/conversation-buffer.ts`, `core/reply-scheduler.ts`,
`agents/whatsapp-agent/intake.ts` (+ test masing-masing).
Diubah: `core/whatsapp-baileys.ts`, `core/config.ts`, `agents/whatsapp-agent/handle.ts`,
`agents/maintenance-agent/index.ts`, `agents/whatsapp-agent/personality.ts` (turunkan persona).

## Catatan

Folder ini bukan git repo, jadi spec tidak di-commit (hanya disimpan sebagai berkas).
