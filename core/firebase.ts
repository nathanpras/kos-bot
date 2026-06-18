/**
 * core/firebase.ts
 * Inisialisasi Firebase Admin SDK + helper akses Firestore.
 * Backend service: pakai service account, bypass security rules dengan aman.
 *
 * Lazy init: app baru dibuat saat pertama kali `getDb()` dipanggil, supaya
 * modul yang tidak butuh Firestore tetap bisa di-import tanpa kredensial.
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { initializeApp, cert, getApps, type App } from 'firebase-admin/app'
import { getFirestore, type Firestore } from 'firebase-admin/firestore'
import { config } from './config.js'
import { createLogger } from './logger.js'

const log = createLogger('Firebase')

let app: App | null = null
let firestore: Firestore | null = null

export function getDb(): Firestore {
  if (firestore) return firestore

  const credPath = resolve(process.cwd(), config.firebase.credentialsPath)
  if (!existsSync(credPath)) {
    throw new Error(
      `[Firebase] Service account tidak ditemukan di "${credPath}". ` +
        'Download dari Firebase Console > Project Settings > Service accounts > Generate new private key, ' +
        'lalu simpan ke config/serviceAccount.json (lihat .env.example).',
    )
  }

  const serviceAccount = JSON.parse(readFileSync(credPath, 'utf8'))
  app = getApps().length ? getApps()[0] : initializeApp({ credential: cert(serviceAccount) })
  firestore = getFirestore(app)
  log.info(`Terhubung ke project "${serviceAccount.project_id}"`)
  return firestore
}

/** Apakah kredensial Firebase tersedia (untuk mode dev / pengecekan). */
export function hasFirebaseCredentials(): boolean {
  return existsSync(resolve(process.cwd(), config.firebase.credentialsPath))
}

/**
 * Tulis baris log ke collection `log` (dipakai web kosmanager juga).
 * Best-effort: kegagalan log tidak boleh menghentikan alur utama.
 */
export async function writeLog(
  text: string,
  color: 'green' | 'red' | 'amber' | 'blue',
  propertyId: string,
): Promise<void> {
  try {
    await getDb()
      .collection('log')
      .add({ text, color, ts: new Date().toISOString(), property_id: propertyId })
  } catch (e) {
    log.warn('Gagal menulis log ke Firestore', e)
  }
}
