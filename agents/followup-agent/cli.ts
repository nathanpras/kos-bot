/**
 * agents/followup-agent/cli.ts
 * Pemicu manual pengingat tindak-lanjut (sebelum n8n di Fase 4).
 *   npx tsx agents/followup-agent/cli.ts reminder
 */
import { sendFollowupReminder } from './index.js'

async function main() {
  const [cmd] = process.argv.slice(2)
  switch (cmd) {
    case 'reminder': {
      const n = await sendFollowupReminder()
      console.log(`Pengingat dikirim untuk ${n} keluhan.`)
      break
    }
    default:
      console.log('Perintah: reminder')
      process.exit(1)
  }
  process.exit(0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
