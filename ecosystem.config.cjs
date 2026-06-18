// Konfigurasi pm2 untuk menjalankan bot 24/7 (auto-restart + auto-start saat server reboot).
// Pakai: `pm2 start ecosystem.config.cjs` lalu `pm2 save && pm2 startup`.
module.exports = {
  apps: [
    {
      name: 'kos-bot',
      script: 'npm',
      args: 'start',
      cwd: __dirname,
      autorestart: true,
      max_restarts: 20,
      restart_delay: 5000,
      time: true,
      env: { NODE_ENV: 'production' },
    },
  ],
}
