import { describe, it, expect, vi } from 'vitest'
import { basicAuth } from './basic-auth.js'

function fakeRes() {
  return { statusCode: 0, headers: {} as Record<string, string>, body: '',
    set(k: string, v: string) { this.headers[k] = v; return this },
    status(c: number) { this.statusCode = c; return this },
    send(b: string) { this.body = b; return this } } as any
}
const cred = Buffer.from('admin:rahasia').toString('base64')

describe('basicAuth', () => {
  const mw = basicAuth({ user: 'admin', password: 'rahasia', openPaths: ['/health', '/assets'] })

  it('tolak tanpa header → 401 + WWW-Authenticate', () => {
    const res = fakeRes(); const next = vi.fn()
    mw({ path: '/dashboard', headers: {} } as any, res, next)
    expect(next).not.toHaveBeenCalled()
    expect(res.statusCode).toBe(401)
    expect(res.headers['WWW-Authenticate']).toContain('Basic')
  })

  it('tolak password salah → 401', () => {
    const res = fakeRes(); const next = vi.fn()
    mw({ path: '/dashboard', headers: { authorization: 'Basic ' + Buffer.from('admin:salah').toString('base64') } } as any, res, next)
    expect(next).not.toHaveBeenCalled()
    expect(res.statusCode).toBe(401)
  })

  it('terima kredensial benar → next()', () => {
    const res = fakeRes(); const next = vi.fn()
    mw({ path: '/dashboard', headers: { authorization: 'Basic ' + cred } } as any, res, next)
    expect(next).toHaveBeenCalled()
  })

  it('lewati openPaths tanpa auth', () => {
    const res = fakeRes(); const next = vi.fn()
    mw({ path: '/health', headers: {} } as any, res, next)
    expect(next).toHaveBeenCalled()
  })

  it('password kosong → terbuka (next)', () => {
    const open = basicAuth({ user: 'admin', password: '', openPaths: [] })
    const res = fakeRes(); const next = vi.fn()
    open({ path: '/dashboard', headers: {} } as any, res, next)
    expect(next).toHaveBeenCalled()
  })
})
