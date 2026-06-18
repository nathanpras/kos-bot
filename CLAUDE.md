# CLAUDE.md

## Tentang Project Ini
Sistem multi-agent AI untuk mengelola kos-kosan secara otomatis. Terdiri dari 4 agent
yang punya kepribadian seperti karyawan manusia (WhatsApp/resepsionis, Admin/bendahara,
Maintenance/teknisi, Followup/pengingat tindak-lanjut keluhan). Tujuannya: operasional rutin kos (keuangan,
maintenance, komunikasi penghuni) berjalan otomatis tanpa campur tangan manager.

## Stack Teknologi
- Runtime: Node.js + **TypeScript** (dijalankan via `tsx`)
- AI: Claude API (Anthropic), model `claude-sonnet-4-6` + Claude Vision
- Messaging: WhatsApp Cloud API (Meta)
- Scheduler: n8n (self-hosted, Fase 4)
- Database: **Firebase / Firestore** (SHARED dengan web app `../kosmanager`), via Firebase Admin SDK
- Server: Express

## PENTING — Integrasi data
- Database BUKAN SQLite. Pakai **Firestore yang sama** dengan web `../kosmanager`.
- Tipe data & skema collection = referensi utama di `../kosmanager/src/types/index.ts`.
- Collection milik web app (JANGAN ubah skemanya): `kamar`, `penghuni`, `tagihan`,
  `pengeluaran`, `maintenance`, `properties`, `kategori`, `tipe_kamar`, `log`, `settings`.
- Collection milik AI (boleh dibuat/ubah): `wa_memory` (state percakapan), `wa_inbox_log`.

## Struktur Penting
- `agents/` = semua agent, masing-masing folder sendiri
- `core/` = shared utilities semua agent
- `core/llm-client.ts` = SEMUA call ke Claude API lewat sini (teks + vision)
- `core/messenger.ts` = SEMUA pengiriman pesan WA lewat sini
- `core/memory.ts` = state percakapan per nomor WA penghuni (Firestore `wa_memory`)
- `core/firebase.ts` = init Firebase Admin + akses Firestore
- `workflows/` = file JSON untuk di-import ke n8n

## Aturan Coding
- Setiap agent WAJIB punya system prompt yang mendefinisikan kepribadiannya.
- Jangan hardcode nomor WA atau API key — semua dari `.env` (`core/config.ts`).
- Setiap agent log aktivitasnya via `core/logger.ts` (berprefiks nama agent).
- Error handling WAJIB di semua fungsi yang call API eksternal (Claude, WA, Firestore).
- Komentar kode boleh Bahasa Indonesia.
- Hormati `DRY_RUN`: kalau true, jangan benar-benar kirim WA — cukup log.

## Aturan Kepribadian Agent
- TIDAK BOLEH terdengar seperti bot / customer service korporat.
- Bahasa santai tapi sopan & profesional.
- Contoh baik: "Oke kak, bukti transfernya sudah kami terima ya. Nanti kami cek dulu."
- Contoh buruk: "Terima kasih. Pembayaran Anda sedang dalam proses verifikasi."
- Tiap agent boleh punya "sifat" sedikit beda tapi masih satu keluarga nada.

## Cara Jalankan
- `npm run dev`     = jalankan WhatsApp Agent (webhook server) mode watch
- `npm run webhook` = expose ngrok untuk terima webhook WA
- `npm run typecheck` = cek tipe TS

## Prioritas Pengembangan (lihat ROADMAP.md)
1. WhatsApp Agent (gateway & routing) — SELESAIKAN DULU
2. Admin Agent (verifikasi transfer, tagihan)
3. Maintenance Agent (keluhan, jadwal servis)
4. Followup Agent (pengingat tindak-lanjut keluhan ke owner + ACC) + n8n workflows
