/**
 * core/config.ts
 * Satu-satunya tempat baca environment variables. Semua modul lain ambil dari sini,
 * supaya tidak ada API key / nomor WA yang di-hardcode di mana-mana.
 */
import 'dotenv/config'

function req(name: string): string {
  const v = process.env[name]
  if (!v || v.trim() === '') {
    // Tidak langsung throw saat import — biar mode dev tetap bisa jalan sebagian.
    // Modul yang benar-benar butuh akan memvalidasi sendiri.
    return ''
  }
  return v.trim()
}

export const config = {
  // Google Gemini (otak agent — teks + vision)
  geminiApiKey: req('GEMINI_API_KEY'),
  geminiModel: req('GEMINI_MODEL') || 'gemini-2.5-flash',

  // WhatsApp Cloud API
  wa: {
    phoneNumberId: req('WA_PHONE_NUMBER_ID'),
    accessToken: req('WA_ACCESS_TOKEN'),
    verifyToken: req('WA_VERIFY_TOKEN'),
    apiVersion: req('WA_API_VERSION') || 'v21.0',
  },

  // Firebase Admin
  firebase: {
    credentialsPath: req('GOOGLE_APPLICATION_CREDENTIALS') || './config/serviceAccount.json',
    projectId: req('FIREBASE_PROJECT_ID'),
  },

  // Manager (kamu)
  managerWaNumber: req('MANAGER_WA_NUMBER'),

  // n8n
  n8nWebhookUrl: req('N8N_WEBHOOK_URL') || 'http://localhost:5678',

  // Secret untuk endpoint /tasks/* (dipanggil n8n). Kosong = endpoint task dimatikan.
  taskSecret: req('TASK_SECRET'),

  // Server
  port: Number(req('PORT') || '3000'),

  // Mode dev: kalau true, pesan WA tidak benar-benar dikirim (hanya di-log)
  dryRun: (req('DRY_RUN') || 'true').toLowerCase() === 'true',

  // Intake percakapan (debounce + jeda manusiawi)
  intake: {
    quietMs: Number(req('INTAKE_QUIET_MS') || '12000'),
    replyDelayMinMs: Number(req('REPLY_DELAY_MIN_MS') || '30000'),
    replyDelayMaxMs: Number(req('REPLY_DELAY_MAX_MS') || '60000'),
    maxProbes: Number(req('INTAKE_MAX_PROBES') || '2'),
  },

  // Dashboard (proteksi + monitoring)
  dashboardUser: req('DASHBOARD_USER') || 'admin',
  dashboardPassword: req('DASHBOARD_PASSWORD'),
  geminiDailyLimit: Number(req('GEMINI_DAILY_LIMIT') || '200'),
} as const

/** Validasi minimal sebelum sebuah fitur dipakai. Lempar error yang jelas. */
export function assertConfig(keys: Array<keyof typeof flatChecks>): void {
  const missing = keys.filter((k) => !flatChecks[k]())
  if (missing.length > 0) {
    throw new Error(
      `[config] Variabel berikut belum diisi di .env: ${missing.join(', ')}`,
    )
  }
}

const flatChecks = {
  gemini: () => !!config.geminiApiKey,
  whatsapp: () => !!config.wa.accessToken && !!config.wa.phoneNumberId,
  manager: () => !!config.managerWaNumber,
} as const

/** Jeda/timer dimatikan di mode dev (DRY_RUN) atau saat test, supaya cepat. */
export function delaysDisabled(): boolean {
  return config.dryRun || process.env.NODE_ENV === 'test'
}
