/**
 * agents/admin-agent/cli.ts
 * Pemicu manual tugas Admin Agent (untuk tes & sementara sebelum n8n di Fase 4).
 *
 * Contoh:
 *   npx tsx agents/admin-agent/cli.ts reminder
 *   npx tsx agents/admin-agent/cli.ts report "Juni 2026"
 *   npx tsx agents/admin-agent/cli.ts tunggakan 5
 */
import { sendBillingReminders, escalateTunggakan } from './billing.js'
import { sendMonthlyReport, formatReport } from './finance-report.js'

async function main() {
  const [cmd, arg] = process.argv.slice(2)
  switch (cmd) {
    case 'reminder':
      await sendBillingReminders(arg)
      break
    case 'report': {
      const r = await sendMonthlyReport(arg)
      console.log(formatReport(r))
      break
    }
    case 'tunggakan':
      await escalateTunggakan(arg ? Number(arg) : undefined)
      break
    default:
      console.log('Perintah: reminder [bulan] | report [bulan] | tunggakan [hari]')
      process.exit(1)
  }
  process.exit(0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
