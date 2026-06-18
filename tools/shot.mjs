/**
 * tools/shot.mjs — ambil screenshot dashboard live pakai headless Chrome (Puppeteer).
 * Dipakai agar perubahan visual bisa diverifikasi langsung.
 *
 * Pakai: node tools/shot.mjs [outfile.png] [--events]
 *   --events  : kirim beberapa pesan tes ke /webhook sebelum screenshot (memicu agent bekerja)
 */
import puppeteer from 'puppeteer'

const URL = 'http://localhost:3000/dashboard'
const out = process.argv[2]?.endsWith('.png') ? process.argv[2] : 'dashboard/_shot.png'
const fireEvents = process.argv.includes('--events')

const MSGS = [
  { from: '628120001111', body: 'kak wifi passwordnya apa ya?' },
  { from: '628120002222', body: 'kak AC kamar 5 bocor parah' },
  { from: '628120004444', body: 'kak mau bayar kos bulan ini' },
]
async function post(m) {
  await fetch('http://localhost:3000/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ from: m.from, type: 'text', text: { body: m.body } }] } }] }] }),
  }).catch(() => {})
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] })
const page = await browser.newPage()
await page.setViewport({ width: 1180, height: 900, deviceScaleFactor: 2 })
const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))

await page.goto(URL, { waitUntil: 'networkidle2', timeout: 30000 })
await sleep(1500) // tunggu aset pixel + 1 siklus animasi

if (fireEvents) { for (const m of MSGS) { await post(m); await sleep(700) } await sleep(1500) }
else { await sleep(2500) } // biarkan agent mulai jalan-jalan

const stage = await page.$('#stage')
await (stage ?? page).screenshot({ path: out })
await browser.close()

if (errors.length) { console.log('CONSOLE ERRORS:'); for (const e of errors) console.log('  ' + e) }
console.log('saved: ' + out)
