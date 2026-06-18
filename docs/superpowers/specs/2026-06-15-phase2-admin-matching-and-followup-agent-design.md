# Phase 2 — Admin Smart-Matching, Agent Pengingat Tindak-Lanjut, & Cleanup

**Tanggal:** 2026-06-15
**Status:** Disetujui (menunggu review spec final)
**Konteks:** Lanjutan setelah penyempurnaan WhatsApp Receptionist (Phase 1). Folder bukan git repo. ESM (import pakai `.js`). `config.dryRun` default true. Test: vitest (`npm test`). Typecheck: `npm run typecheck`. Firestore di-share dgn web app `../kosmanager` — data boleh ditulis, **skema jangan diubah**.

---

## Ringkasan

Tiga pekerjaan independen, dikerjakan berurutan dengan checkpoint:

1. **Admin Agent** — pencocokan bukti transfer lebih pintar: deteksi bayar sebagian + idempotensi.
2. **Marketing Agent → Agent Pengingat Tindak-Lanjut** — repurpose total. Mengingatkan owner soal keluhan yang belum di-ACC selesai. (Mamikos scraper di-drop: kos selalu penuh.)
3. **Cleanup** — DRY `stripFence`, rapikan cabang prioritas `medium` yang mati.

---

## Item 1 — Admin: pencocokan transfer lebih pintar

**File utama:** `agents/admin-agent/index.ts` (fungsi `matchTransfer`, `handleTransferProof`).
**Test:** `agents/admin-agent/transfer-match.test.ts`.
**Mungkin perlu helper baru di:** `core/db.ts`.

### Keputusan yang sudah disepakati
- **Kode unik:** TIDAK dipakai. Cocok hanya kalau nominal **persis** sama dengan sisa tagihan.
- **Bayar sebagian:** otomatis dicatat sebagai `kurang` + lapor manager.
- **Idempotensi:** cek status tagihan (tanpa koleksi baru).

### Logika `matchTransfer` (diperluas)

`MatchResult.decision` menjadi: `'auto_lunas' | 'auto_partial' | 'ambiguous' | 'not_bukti' | 'no_match'`.

Urutan keputusan:
1. `!is_bukti_transfer` → `not_bukti`.
2. `nominal == null` → `ambiguous` ("nominal tidak terbaca").
3. `tagihanBelum.length === 0` → `no_match`.
4. **Exact match:** tagihan dgn `sisa === nominal`.
   - tepat 1 → `auto_lunas` (perilaku lama, dipertahankan).
   - >1 → `ambiguous` (perlu konfirmasi).
5. Kalau tidak ada exact match → **kandidat sebagian:** tagihan dgn `0 < nominal < sisa`.
   - tepat 1 → `auto_partial` (catat `kurang` pada tagihan itu).
   - >1 → `ambiguous`.
6. Selain itu (mis. overpay `nominal > sisa` semua, atau tak ada kandidat) → `ambiguous`.

### Idempotensi (di `handleTransferProof`, sebelum menulis)

Sebelum memanggil `bayarTagihan` (baik `auto_lunas` maupun `auto_partial`):
- Cek daftar tagihan penghuni: kalau **sudah ada** tagihan dgn `jumlah_bayar === data.nominal` **dan** `tgl === today()`, anggap bukti yang sama dikirim ulang.
- Aksi: **jangan catat lagi**, balas ramah ("pembayaran ini sudah tercatat sebelumnya kok kak 🙏"), selesai. Tidak ada notifikasi manager (bukan kondisi error).

Helper murni yang mudah dites, mis. `sudahTercatat(tagihanList, nominal, tgl): boolean` (boleh di `index.ts` atau `core/db.ts`).

### Balasan & efek samping
- `auto_lunas` → seperti sekarang.
- `auto_partial` → `bayarTagihan(id, nominal, jumlah, today)` (hasil `kurang`), `writeLog` (warna `amber`), balas: "Oke kak {nama}, diterima pembayaran {Rp nominal} untuk {bulan} ya. Tercatat **sebagian**, sisanya {Rp sisaBaru}. Makasih 🙏", lalu `notifyManager` (info pembayaran sebagian + sisa).
- `ambiguous` / lainnya → seperti sekarang (balas sopan + eskalasi manager, JANGAN ubah data).

### Test (transfer-match.test.ts)
Fungsi murni `matchTransfer` + `sudahTercatat`:
- exact 1 → `auto_lunas`.
- exact >1 → `ambiguous`.
- nominal < sisa tepat 1 → `auto_partial`.
- nominal < sisa di >1 tagihan → `ambiguous`.
- overpay (nominal > semua sisa) → `ambiguous`.
- `is_bukti_transfer=false` → `not_bukti`; nominal null → `ambiguous`; tagihan kosong → `no_match`.
- `sudahTercatat`: true kalau ada nominal+tgl sama; false kalau beda.

---

## Item 2 — Marketing → Agent Pengingat Tindak-Lanjut

Repurpose total. Tujuan: owner tidak lupa **menindaklanjuti** keluhan yang sudah masuk. Notifikasi real-time saat keluhan masuk **sudah ada** di Maintenance Agent (`maintenance-agent/index.ts` → `notifyManager`) dan **tetap dipertahankan**. Agent ini menambah lapisan pengingat + ACC.

### Perubahan struktur
- **Rename folder** `agents/marketing-agent/` → `agents/followup-agent/`.
- **Hapus:** `mamikos-monitor.ts` dan fungsi lama (`getKamarKosong`, `alertKamarKosong`, `draftPromo`) — tidak relevan (kos penuh).
- **Persona** di `config/personalities.json`: dari "marketing/sales" → "asisten yang ngingetin owner" (nada satu keluarga: santai, sopan, to the point).
- Update wiring di tempat yang meng-import marketing-agent (cek `whatsapp-agent/index.ts` & CLI).

### Konsep "selesai" = ACC
Sebuah keluhan (dokumen `maintenance`) dianggap beres kalau `status === 'selesai'`. Status itu bisa di-set lewat **dua jalur** (keduanya menulis ke Firestore yang sama):
- **Web app kosmanager** (seperti biasa).
- **Balas via WA** ke agent (lihat di bawah).

Selama `status !== 'selesai'` (yaitu `open` / `in_progress`), keluhan masih "belum di-ACC" dan akan diingatkan.

### A. Pengingat harian (periodik)
Fungsi `sendFollowupReminder()`:
- Baca semua `maintenance` dgn `status` ∈ {`open`, `in_progress`}.
- Kalau kosong → tidak kirim apa-apa (atau log saja).
- Urutkan: prioritas `high` → `medium` → `low`, lalu tertua (`tgl` paling lama) dulu.
- Susun digest **bernomor** ke owner via `notifyManager`, tiap baris: nomor, ikon prioritas, kamar, masalah, umur ("3 hari"), status.
- Cadence: **harian**, mengingatkan **semua** keluhan yang belum `selesai` (tanpa ambang per-prioritas). Pemicu nyata via n8n (Phase 4); untuk sekarang lewat CLI + workflow JSON.
- Read-only ke `maintenance` untuk jalur ini.

Helper murni yang dites: `buildReminderDigest(items, today): { teks, urutan: Maintenance[] }` — `urutan` adalah daftar terurut deterministik supaya penomoran konsisten dgn ACC.

### B. On-demand & ACC via WA (jalur khusus manager)
Pesan WA dari **nomor manager** (`config.managerWaNumber`) tidak diperlakukan sebagai penghuni; dialihkan ke handler perintah manager di followup-agent.

Perintah yang dikenali (deteksi sederhana berbasis kata kunci/regex, bukan LLM, supaya pasti):
- **Lihat daftar** — mis. "keluhan", "keluhan apa aja", "yang belum selesai" → balas digest bernomor yang sama dgn `buildReminderDigest`.
- **ACC selesai** — mis. "selesai 2", "acc 2", "beres 2" (by nomor) atau "selesai kamar 5" (by kamar) → set `status: 'selesai'` pada keluhan terkait, balas konfirmasi ("Sip, keluhan #2 (AC kamar 5) ditandai selesai ✅").
  - Penomoran memakai urutan deterministik dari daftar open saat itu (sort yang sama dgn digest). Stateless.
  - Kalau nomor di luar rentang / kamar punya >1 keluhan open → balas minta perjelas, jangan ubah data.

Helper murni yang dites: `parseManagerCommand(text): { kind: 'list' } | { kind: 'ack', by: 'nomor', n } | { kind: 'ack', by: 'kamar', kamar } | { kind: 'unknown' }`.

### Penulisan status
Tambah helper di `core/db.ts`: `setMaintenanceStatus(id, status: 'open'|'in_progress'|'selesai'): Promise<void>` (update field `status` saja). Konsisten dgn pola `addMaintenance`/`bayarTagihan` yang sudah menulis data domain.

### Wiring WA
Di entrypoint WhatsApp (`whatsapp-agent/index.ts` atau `handle.ts`): jika `from === normalizePhone(config.managerWaNumber)` → panggil handler manager followup-agent lebih dulu; kalau perintah tidak dikenali, lanjut alur normal (atau balas bantuan singkat). Detail urutan dipastikan saat plan setelah membaca entrypoint.

### Pemicu periodik
- CLI: `agents/followup-agent/cli.ts` (pola sama dgn agent lain) untuk jalankan `sendFollowupReminder()`.
- Workflow: `workflows/complaint-followup.json` (pola sama dgn `finance-report.json`) untuk n8n harian.

### Test (followup-agent)
- `buildReminderDigest`: urutan prioritas+umur benar; penomoran; teks memuat kamar/masalah/umur; daftar kosong → digest kosong/null.
- `parseManagerCommand`: list, ack by nomor, ack by kamar, unknown; tahan variasi ("acc", "selesai", "beres", huruf besar/kecil).
- Umur hari dihitung benar dari `tgl`.

---

## Item 3 — Cleanup

- **DRY `stripFence`:** sekarang diduplikasi di `transfer-verifier.ts`, `complaint-handler.ts` (dan kemungkinan `whatsapp-agent/parse.ts`). Pindah ke satu util `core` (mis. `core/llm-json.ts` dgn `stripFence` + opsional `parseJsonLoose`), lalu semua pemakai impor dari sana. Verifikasi tak ada duplikat tersisa via grep.
- **Cabang prioritas `medium` mati:** `prioritasOf` hanya menghasilkan `low`/`high`. Telusuri & rapikan cabang/penanganan `medium` yang tak terjangkau (tanpa mengubah tipe `Maintenance` milik web app). Kalau ternyata tak ada cabang nyata, cukup dokumentasikan bahwa AI tidak menghasilkan `medium`.
- Pastikan `npm test` hijau & `npm run typecheck` bersih setelah cleanup.

---

## Prinsip yang dijaga (dari CLAUDE.md)
- Hormati `DRY_RUN` (jangan benar-benar kirim WA saat true).
- Tiap call API eksternal (Claude/WA/Firestore) wajib error handling; agent best-effort, tidak melempar ke webhook.
- Jangan hardcode nomor/API key — semua dari `core/config.ts`.
- Persona agent tidak boleh terdengar seperti bot korporat.
- Jangan ubah skema koleksi web app; hanya tulis data (`status`, `jumlah_bayar`, dst).

## Urutan implementasi
1. Item 1 (Admin) — TDD, test hijau, checkpoint.
2. Item 2 (Followup agent) — TDD untuk fungsi murni, lalu wiring, checkpoint.
3. Item 3 (Cleanup) — refactor aman, test hijau, typecheck bersih.

## Di luar lingkup (YAGNI)
- Mamikos scraper / pemantauan listing eksternal.
- Pengingat perpanjangan kontrak (penghuni selalu lanjut; berhenti ngomong sendiri).
- Laporan keuangan terjadwal baru (owner cek sendiri; rekap Admin sudah ada).
- Koleksi Firestore baru untuk ledger transfer (idempotensi pakai cek status tagihan).
