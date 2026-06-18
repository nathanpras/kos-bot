# Workflows n8n

File JSON di sini diimpor ke n8n untuk menjalankan tugas terjadwal. Tiap workflow
hanya memanggil endpoint `/tasks/*` di server agent (lihat `agents/whatsapp-agent/index.ts`).

| File | Jadwal (cron) | Memanggil |
|------|---------------|-----------|
| `billing-reminder.json` | `0 8 1 * *` (tgl 1, 08.00) | `POST /tasks/billing-reminder` |
| `finance-report.json` | `0 9 1 * *` (tgl 1, 09.00) | `POST /tasks/finance-report` |
| `ac-maintenance.json` | `0 8 1 */2 *` (tiap 2 bulan, tgl 1) | `POST /tasks/ac-maintenance` |

## Cara pakai
1. Jalankan n8n (Docker):
   ```bash
   docker run -it --rm -p 5678:5678 -v n8n_data:/home/node/.n8n n8nio/n8n
   ```
2. Buka http://localhost:5678 → **Import from File** → pilih file `.json` di folder ini.
3. Edit node **HTTP Request**:
   - Ganti `GANTI_DENGAN_TASK_SECRET` dengan nilai `TASK_SECRET` di `.env`.
   - URL `http://host.docker.internal:3000` mengarah ke server agent di host.
     (Di Linux, mungkin perlu `--add-host=host.docker.internal:host-gateway` saat run.)
4. Pastikan server agent jalan (`npm run dev`) lalu **Activate** workflow.

## Catatan
- Tidak ada `wa-webhook.json`: pesan WA masuk langsung ke server agent
  (`/webhook`) via WhatsApp Cloud API, tidak lewat n8n.
- Uji manual tanpa n8n:
  ```bash
  curl -X POST http://localhost:3000/tasks/billing-reminder \
    -H "X-Task-Secret: <TASK_SECRET>" -H "Content-Type: application/json" -d '{}'
  ```
