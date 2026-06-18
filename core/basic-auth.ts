/**
 * Middleware Express: HTTP Basic Auth sederhana untuk melindungi dashboard & endpoint kontrol.
 * openPaths (mis. /health, /assets) dilewati. Password kosong → terbuka (peringatan dicetak
 * saat startup oleh pemanggil). Endpoint /tasks/* punya proteksi sendiri (X-Task-Secret).
 */
import type { Request, Response, NextFunction } from 'express'

export function basicAuth(opts: { user: string; password: string; openPaths?: string[] }) {
  const open = opts.openPaths ?? []
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!opts.password) return next() // tak diset → terbuka
    if (open.some((p) => req.path === p || req.path.startsWith(p + '/'))) return next()
    const hdr = (req.headers.authorization as string) || ''
    const [scheme, encoded] = hdr.split(' ')
    if (scheme === 'Basic' && encoded) {
      const [u, p] = Buffer.from(encoded, 'base64').toString().split(':')
      if (u === opts.user && p === opts.password) return next()
    }
    res.set('WWW-Authenticate', 'Basic realm="Kos Dashboard"').status(401).send('Autentikasi diperlukan')
  }
}
