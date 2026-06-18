# DESIGN — Kantor Live Kos Manager AI

> Prinsip: **desain dulu, baru kode.** Tata letak harus masuk akal seperti kantor
> sungguhan — tiap benda punya tujuan, tiap zona punya fungsi, estetika maksimum.

## Keputusan besar
Memakai **floor plan profesional bawaan Pixel Agents** (`layout.json`, 21×22) dan
merendernya **1:1** — bukan tata letak buatan tangan amatir. Layout ini sudah dirancang
desainer game: meja+monitor+kursi presisi, sofa berkelompok mengelilingi meja kopi,
tanaman ditempatkan dengan sengaja. Inilah yang menyelesaikan keluhan:
komputer melayang, kursi tak menghadap, sofa berantakan, tanaman acak.

## Palet warna (Colorize Photoshop-style, grayscale → HSL)
| Elemen | Warna (h,s,b,c) | Kesan |
|--------|-----------------|-------|
| Lantai utama | `h35 s30 b15` | kayu hangat (parket) |
| Karpet lounge | `h214 s30 b-100 c-55` | biru tua mewah |
| Dinding | `h240 s25` | biru-abu elegan |

## Tata letak final (custom, `OFFICE_FURN` di index.html)
Memakai **tiles + dinding + warna** dari layout profesional, tapi **furnitur ditata ulang**
agar logis & sesuai jumlah agent:

- **Ruang kerja (kayu, kiri):** **4 meja kerja terpisah** dalam grid 2×2. Tiap meja =
  `DESK_FRONT` + monitor `PC_BACK` (**layar menghadap si agent**, kita lihat punggung monitor +
  keyboard — konsisten dgn agent yg menghadap kamera). Agent **DUDUK DI BELAKANG meja**
  menghadap ke kamera (`down`) — **meja menutupi badan bawah** (mekanisme z-sort pixel-agents
  *"occlude from below"*), sehingga yang terlihat hanya **kepala + bahu di atas monitor** =
  jelas "orang bekerja di komputer". **PENTING:** menghadap `up` (utara) MUSTAHIL terlihat duduk
  di engine ini — kaki di sisi selatan badan tak bisa ditutupi furnitur apa pun → selalu tampak
  berdiri/di bawah kursi. Hanya duduk-di-belakang-meja (badan bawah ketutup meja) yang benar.
- **Lounge (karpet biru, kanan-atas):** set sofa lengkap & simetris (back · 2 side · front)
  mengelilingi meja kopi, **terpusat di tengah ruang**.
- **Break / cafe nook (ubin, kanan-bawah):** simetris — meja kecil + 2 kursi di tengah,
  tanaman di kedua pojok. Ubin dilembutkan (warna hangat, kontras ditekan) — bukan
  hitam-putih keras lagi. (Mesin kopi yang dulu "melayang" di lantai dihapus.)

### Aturan realisme yang diperbaiki — DUDUK (akar masalah & solusi)
- **Akar masalah:** z-sort lama (`CHAR_ZOFF=18`) membuat karakter selalu di DEPAN furnitur se-tile,
  jadi tak ada yang bisa menutupi kaki → menghadap `up`/`down` di depan meja selalu tampak berdiri.
- **Solusi (pixel-agents):** `CHAR_ZOFF=4` (<16) → meja `DESK_FRONT` (h32) digambar **di depan**
  karakter dan **menutupi badan bawahnya**. Karakter duduk di tile baris meja (`deskRow`),
  `face:'down'`, badan bawah ketutup meja, kepala+bahu muncul di atas monitor = "orang kerja di komputer".
- **Lift gambar `-6px` saat duduk** agar kepala + bahu cukup terlihat di atas monitor (bukan cuma kepala).
- Tile permukaan meja (baris `deskRow`, `bg`) **walkable** → agent bisa pathfind & duduk di sana.

## Zona (referensi awal)
```
  ┌─ DINDING ATAS: rak buku ganda · jam · lukisan · tanaman gantung ─┐
  │  [Perpustakaan/arsip]                         [Galeri/dekor]      │
  │                                                                   │
  │   [MEJA 1] PC▒        [MEJA 2] PC▒              ▒▒ LOUNGE ▒▒       │
  │    kursi (agent ↑)     kursi (agent ↑)         sofa ⊓ meja kopi   │
  │                                                  sofa ⊔ (karpet)   │
  │   [MEJA 3] PC▒        [MEJA 4] PC▒                                 │
  │    kursi (agent ↑)     kursi (agent ↑)          break: meja+kursi │
  │                                                                   │
  │   tanaman · tempat sampah          tanaman · cafe nook · tanaman  │
  └───────────────────────────────────────────────────────────────────┘
```

### Penempatan 4 Agent (4 meja terpisah, duduk di belakang meja menghadap kamera)
| Agent | Meja | Hadap | Alasan realistis |
|-------|------|-------|------------------|
| Resepsionis (WhatsApp) | kiri-atas | down | dekat lobi/pintu, mudah menyapa |
| Bendahara (Admin) | kanan-atas | down | dekat arsip/rak |
| Teknisi (Maintenance) | kiri-bawah | down | dekat jalur keluar untuk keliling |
| Follow-up | kanan-bawah | down | dekat lounge/meeting |

### Aturan realisme (dipakai engine)
1. **Monitor di atas meja**: PC dirender pada baris yang sama dengan meja, bukan melayang.
2. **Duduk di belakang meja** (`face:'down'`): meja menutupi badan bawah → tampak duduk.
3. **Karakter duduk** di tile baris meja (permukaan meja `bg` jadi walkable).
4. **Collision + pathfinding (BFS)**: dinding, void, dan footprint furnitur jadi blocked —
   karakter mengitari perabot, tidak menembus meja/sofa.
5. **Kepribadian saat idle**: tiap agent jalan-jalan ke tempat favorit (lobi, rak,
   tanaman) lalu kembali ke kursinya saat ada tugas.

### Animasi & perilaku karakter (acuan: source pixel-agents)
Sprite sheet `char_*.png` = **3 baris × 7 kolom**, frame 16×32. Baris = arah
(`down`=0, `up`=1, `side`=2; `left` = flip dari `right`). Pemetaan frame mengikuti
`getCharacterSprites()` pixel-agents:
- **walk** = kolom `[0,1,2,1]` (siklus 4 frame, durasi `WALK_FRAME=0.15s`).
- **idle** = kolom `1`.
- **typing** (state kerja) = kolom `[3,4]` (durasi `TYPE_FRAME=0.3s`).
- **reading** = kolom `[5,6]` (belum dipakai; tersedia bila ingin bedakan baca vs ketik).

Aturan duduk & perilaku (disamakan dengan `constants.ts` pixel-agents):
- **Duduk = `CHAR_ZOFF=4` + `face:'down'` + lift `-6px`**: meja menutupi badan bawah (occlude
  from below ala pixel-agents), kepala+bahu di atas monitor. Menghadap `up` tak bisa (kaki selalu kelihatan).
- **Kebanyakan DUDUK bekerja**: `restless` (lama duduk) ~42–150 dtk meniru
  `SEAT_REST 120–240s`; agent sesekali keliling ke tempat favorit lalu kembali & duduk.
- **Kecepatan jalan** ≈ `WALK_SPEED 48px/s`.

## Verifikasi
Setiap perubahan visual dicek dengan screenshot Puppeteer (`npm run shot`) — tidak menebak.
State karakter (duduk/kerja/jalan) bisa dipaksa lewat hook render sementara untuk inspeksi.
