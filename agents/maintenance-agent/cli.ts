/**
 * agents/maintenance-agent/cli.ts
 * Pemicu manual tugas Maintenance Agent (tes & sementara sebelum n8n di Fase 4).
 *
 * Contoh:
 *   npx tsx agents/maintenance-agent/cli.ts ac "tanggal 20 Juni"
 *   npx tsx agents/maintenance-agent/cli.ts keluhan 628123456789 "AC kamar 3 tidak dingin"
 */
import { sendAcMaintenanceNotice } from './schedule.js'
import { handleComplaint } from './index.js'
import { classifyComplaint } from './complaint-handler.js'

async function main() {
  const [cmd, a, b] = process.argv.slice(2)
  switch (cmd) {
    case 'ac':
      await sendAcMaintenanceNotice(a)
      break
    case 'keluhan':
      if (!a) throw new Error('Pakai: keluhan <nomorWA> "<teks keluhan>"')
      // TODO: jembatan sementara — akan diganti intake orchestrator di task berikutnya.
      { const c = await classifyComplaint(b ?? '')
        console.log(await handleComplaint({ phone: a, kamar: c.kamar, ringkasan: c.masalah, kategori: c.kategori })) }
      break
    default:
      console.log('Perintah: ac [perkiraanTanggal] | keluhan <nomorWA> "<teks>"')
      process.exit(1)
  }
  process.exit(0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
