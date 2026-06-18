/**
 * core/db.ts
 * Helper akses Firestore untuk data kos (collection milik web kosmanager).
 * Semua baca/tulis data domain lewat sini supaya konsisten & mudah dites.
 */
import type { QuerySnapshot } from 'firebase-admin/firestore'
import { getDb } from './firebase.js'
import { normalizePhone } from './messenger.js'
import type { Penghuni, Tagihan, Kamar, Property, Pengeluaran, Maintenance } from './types.js'

function mapDocs<T>(snap: QuerySnapshot): T[] {
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as T)
}

// ---------- Penghuni ----------

export async function getAllPenghuni(): Promise<Penghuni[]> {
  return mapDocs<Penghuni>(await getDb().collection('penghuni').get())
}

/** Cari penghuni dari nomor WA (cocokkan hp ternormalisasi). */
export async function findPenghuniByPhone(rawPhone: string): Promise<Penghuni | null> {
  const phone = normalizePhone(rawPhone)
  const all = await getAllPenghuni()
  return all.find((p) => normalizePhone(p.hp) === phone) ?? null
}

/** Cari penghuni berdasarkan kemiripan nama (case-insensitive, substring 2 arah). */
export function matchPenghuniByName(all: Penghuni[], nama: string): Penghuni[] {
  const q = nama.trim().toLowerCase()
  if (!q) return []
  return all.filter((p) => {
    const n = p.nama.toLowerCase()
    return n === q || n.includes(q) || q.includes(n)
  })
}

// ---------- Tagihan ----------

export async function getAllTagihan(): Promise<Tagihan[]> {
  return mapDocs<Tagihan>(await getDb().collection('tagihan').get())
}

/** Tagihan yang belum lunas untuk bulan tertentu (status belum/kurang). */
export async function getTagihanBelum(bulan: string): Promise<Tagihan[]> {
  const all = await getAllTagihan()
  return all.filter((t) => t.bulan === bulan && t.status !== 'lunas')
}

/** Semua tagihan belum lunas (lintas bulan) milik satu penghuni (by nama). */
export function tagihanBelumOf(all: Tagihan[], namaPenghuni: string): Tagihan[] {
  const n = namaPenghuni.trim().toLowerCase()
  return all.filter((t) => t.penghuni.trim().toLowerCase() === n && t.status !== 'lunas')
}

/**
 * Tandai (sebagian) pembayaran tagihan. Status mengikuti aturan web kosmanager:
 * lunas kalau jumlah_bayar >= jumlah, selain itu kurang.
 */
export async function bayarTagihan(
  id: string,
  jumlahBayar: number,
  jumlahTagihan: number,
  tgl: string,
): Promise<'lunas' | 'kurang'> {
  const status: 'lunas' | 'kurang' = jumlahBayar >= jumlahTagihan ? 'lunas' : 'kurang'
  await getDb().collection('tagihan').doc(id).update({ jumlah_bayar: jumlahBayar, tgl, status })
  return status
}

// ---------- Kamar & Property ----------

export async function getAllKamar(): Promise<Kamar[]> {
  return mapDocs<Kamar>(await getDb().collection('kamar').get())
}

export async function getAllProperties(): Promise<Property[]> {
  return mapDocs<Property>(await getDb().collection('properties').get())
}

export async function getDefaultProperty(): Promise<Property | null> {
  const props = await getAllProperties()
  return props.find((p) => p.is_default) ?? props[0] ?? null
}

// ---------- Pengeluaran ----------

export async function getAllPengeluaran(): Promise<Pengeluaran[]> {
  return mapDocs<Pengeluaran>(await getDb().collection('pengeluaran').get())
}

// ---------- Maintenance ----------

/** Catat laporan maintenance baru. Mengembalikan id dokumen. */
export async function addMaintenance(data: Omit<Maintenance, 'id'>): Promise<string> {
  const ref = await getDb().collection('maintenance').add(data)
  return ref.id
}

/** Semua dokumen maintenance (untuk pengingat tindak-lanjut). */
export async function getAllMaintenance(): Promise<Maintenance[]> {
  return mapDocs<Maintenance>(await getDb().collection('maintenance').get())
}

/** Ubah status satu keluhan (data saja, bukan skema). Dipakai saat ACC. */
export async function setMaintenanceStatus(
  id: string,
  status: 'open' | 'in_progress' | 'selesai',
): Promise<void> {
  await getDb().collection('maintenance').doc(id).update({ status })
}
