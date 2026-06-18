# Aset dashboard

## `pixel/` — resource pack Pixel Agents (MIT)
Sprite pixel-art (karakter, furnitur, lantai, dinding) di folder `pixel/` berasal dari
proyek **[Pixel Agents](https://github.com/pixel-agents-hq/pixel-agents)** — lisensi **MIT**,
© 2026 Pablo De Lucca. Lisensi MIT mengizinkan penggunaan, penyalinan, modifikasi, dan
distribusi, dengan menyertakan notis hak cipta. Atribusi juga tampil di panel dashboard.

Struktur:
- `pixel/characters/char_0..5.png` — spritesheet karakter 112×96 (frame 16×32; baris down/up/right, 7 kolom). Mapping animasi: walk `[0,1,2,1]`, typing `[3,4]`, reading `[5,6]`, idle = frame 1; arah kiri = mirror dari kanan.
- `pixel/floors/floor_0..8.png` — ubin lantai 16×16.
- `pixel/walls/wall_0.png` — set dinding 64×128 (saat ini dinding dirender via warna `WALL_COLOR`).
- `pixel/furniture/<ID>/...` — sprite + `manifest.json` per item.
- `pixel/sprites-index.json` — indeks `id → {path,w,h}` (dibuat dari manifest) untuk loader dashboard.

## Tileset alternatif (opsional)
Untuk gaya lain kamu bisa pakai pack lain (mis. LimeZu Modern Office — **berbayar &
tidak boleh diredistribusi**, jadi tidak dibundel). Cara: tambah sprite ke `pixel/furniture/...`
+ `manifest.json`, regenerasi `sprites-index.json`, lalu rujuk ID-nya di `dashboard/index.html`.
