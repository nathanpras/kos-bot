/**
 * agents/whatsapp-agent/index.ts
 * Entry point WhatsApp Agent (resepsionis): webhook Meta + dashboard live + endpoint tugas n8n.
 * Logika penanganan pesan dipindah ke parse.ts (ekstrak) + handle.ts (pipeline).
 */
import { resolve } from 'node:path'
import express, { type Request, type Response } from 'express'
import { config } from '../../core/config.js'
import { createLogger } from '../../core/logger.js'
import { onActivity, getRecentActivity } from '../../core/activity.js'
import { sendBillingReminders, escalateTunggakan } from '../admin-agent/billing.js'
import { sendMonthlyReport } from '../admin-agent/finance-report.js'
import { sendAcMaintenanceNotice } from '../maintenance-agent/schedule.js'
import { sendFollowupReminder } from '../followup-agent/index.js'
import { handleIncoming } from './handle.js'
import { startWhatsApp, stopWhatsApp, resumeWhatsApp, getBotStatus } from '../../core/whatsapp-baileys.js'
import { basicAuth } from '../../core/basic-auth.js'
import { getUsage } from '../../core/gemini-usage.js'

const log = createLogger('WA-Agent')
const app = express()
app.use(express.json())

// Proteksi dashboard & kontrol. /health, /favicon, /assets, /tasks (punya X-Task-Secret) dibuka.
app.use(basicAuth({
  user: config.dashboardUser,
  password: config.dashboardPassword,
  openPaths: ['/health', '/favicon.ico', '/assets', '/tasks'],
}))
if (!config.dashboardPassword) {
  log.warn('⚠️  DASHBOARD_PASSWORD kosong — dashboard TERBUKA untuk siapa saja. Isi di .env sebelum deploy publik.')
}

// Aset statis dashboard (sprite pixel, dll) → /assets/...
app.use('/assets', express.static(resolve(process.cwd(), 'dashboard', 'assets')))

// Pesan masuk WhatsApp ditangani lewat Baileys (lihat startWhatsApp di bawah), bukan webhook.

app.get('/health', (_req, res) => res.json({ ok: true, dryRun: config.dryRun }))
app.get('/favicon.ico', (_req, res) => res.status(204).end())

// --- Dashboard live ---
app.get('/', (_req, res) => res.redirect('/dashboard'))
app.get('/dashboard', (_req, res) => res.sendFile(resolve(process.cwd(), 'dashboard', 'index.html')))

// Stream aktivitas via Server-Sent Events. Browser auto-reconnect.
app.get('/events', (req: Request, res: Response) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
  res.flushHeaders?.()
  for (const ev of getRecentActivity()) res.write(`data: ${JSON.stringify(ev)}\n\n`)
  const unsub = onActivity((ev) => res.write(`data: ${JSON.stringify(ev)}\n\n`))
  const ping = setInterval(() => res.write(': ping\n\n'), 25_000)
  req.on('close', () => {
    clearInterval(ping)
    unsub()
  })
})

// --- Status bot + pemakaian Gemini (untuk pill status & meter di dashboard) ---
app.get('/status', (_req, res) => res.json({ bot: getBotStatus(), gemini: getUsage() }))

// --- Kontrol bot: sambung/putus koneksi WhatsApp (proses tetap hidup) ---
app.post('/control/start', async (_req, res) => {
  try {
    await resumeWhatsApp()
    res.json({ ok: true, state: getBotStatus().state })
  } catch (e) {
    log.error('Gagal start bot', e)
    res.status(500).json({ ok: false, error: 'Gagal menyalakan bot — cek log server.' })
  }
})
app.post('/control/stop', async (_req, res) => {
  try {
    await stopWhatsApp()
    res.json({ ok: true, state: getBotStatus().state })
  } catch (e) {
    log.error('Gagal stop bot', e)
    res.status(500).json({ ok: false, error: 'Gagal mematikan bot — cek log server.' })
  }
})

// --- Endpoint tugas terjadwal (dipanggil n8n via cron), dilindungi X-Task-Secret ---
function taskAuth(req: Request, res: Response): boolean {
  if (!config.taskSecret) {
    res.status(503).json({ ok: false, error: 'TASK_SECRET belum diset' })
    return false
  }
  if (req.header('X-Task-Secret') !== config.taskSecret) {
    res.status(401).json({ ok: false, error: 'secret salah' })
    return false
  }
  return true
}

function task(name: string, fn: (body: any) => Promise<unknown>) {
  return async (req: Request, res: Response) => {
    if (!taskAuth(req, res)) return
    try {
      const result = await fn(req.body ?? {})
      log.info(`Task "${name}" selesai`)
      res.json({ ok: true, result })
    } catch (e) {
      log.error(`Task "${name}" gagal`, e)
      res.status(500).json({ ok: false, error: String(e) })
    }
  }
}

app.post('/tasks/billing-reminder', task('billing-reminder', (b) => sendBillingReminders(b.bulan)))
app.post('/tasks/finance-report', task('finance-report', (b) => sendMonthlyReport(b.bulan)))
app.post('/tasks/tunggakan', task('tunggakan', (b) => escalateTunggakan(b.hari)))
app.post('/tasks/ac-maintenance', task('ac-maintenance', (b) => sendAcMaintenanceNotice(b.perkiraanTanggal)))
app.post('/tasks/complaint-followup', task('complaint-followup', () => sendFollowupReminder()))

app.listen(config.port, () => {
  log.info(`Dashboard live di http://localhost:${config.port}/dashboard`)
  log.info(`DRY_RUN = ${config.dryRun} (pesan ${config.dryRun ? 'TIDAK' : ''} benar-benar dikirim)`)
})

// Mulai koneksi WhatsApp via Baileys. Saat pertama kali, QR akan muncul di terminal — scan dari HP.
startWhatsApp(handleIncoming).catch((e) => log.error('Gagal start WhatsApp (Baileys)', e))

export { app }
