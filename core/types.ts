/**
 * core/types.ts
 * Cermin tipe data Firestore dari web app kosmanager.
 * Sumber kebenaran: ../../kosmanager/src/types/index.ts — JANGAN ubah skema,
 * hanya salin field yang dipakai agent AI.
 */

export interface Kamar {
  id: string
  nomor: string
  tipe: string
  harga: number
  status: 'kosong' | 'terisi' | 'telat' | 'booked'
  property_id: string
  kategori?: string
  keterangan?: string
}

export interface Penghuni {
  id: string
  nama: string
  kamar: string
  hp: string
  masuk: string
  kontrak_selesai?: string
  property_id: string
  jenis_kelamin?: 'L' | 'P'
}

export interface Tagihan {
  id: string
  penghuni: string
  kamar: string
  bulan: string
  jumlah: number
  status: 'belum' | 'lunas' | 'kurang'
  property_id: string
  tgl?: string
  jumlah_bayar?: number
  jatuh_tempo?: string
  createdAt: string
}

export interface Pengeluaran {
  id: string
  deskripsi: string
  jumlah: number
  kategori: string
  tgl: string
  property_id: string
  keterangan?: string
}

export interface Maintenance {
  id: string
  kamar: string
  deskripsi: string
  status: 'open' | 'in_progress' | 'selesai'
  prioritas: 'low' | 'medium' | 'high'
  tgl: string
  property_id: string
  catatan?: string
}

export interface LogEntry {
  id: string
  text: string
  color: 'green' | 'red' | 'amber' | 'blue'
  ts: string
  property_id: string
}

export interface Property {
  id: string
  nama: string
  alamat: string
  no_hp: string
  bank_nama?: string
  bank_rekening?: string
  bank_an?: string
  is_default?: boolean
  created_at: string
}

// --- Collection milik AI agent (bukan bagian skema web app) ---

/** State percakapan per nomor WA. Collection: wa_memory (doc id = nomor WA). */
export interface WaMemory {
  phone: string
  /** Riwayat pesan ringkas untuk konteks (dibatasi N terakhir). */
  history: Array<{ role: 'user' | 'assistant'; text: string; ts: string }>
  /** Agent/topik aktif terakhir, mis. 'admin' | 'maintenance' | 'wa'. */
  lastIntent?: string
  updatedAt: string
}
