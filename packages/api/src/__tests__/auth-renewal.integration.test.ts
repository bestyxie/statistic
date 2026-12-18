import { beforeEach, describe, expect, it } from 'vitest'
import app from '../index'
import { createInMemoryD1, type LocalD1 } from '../local-db'
import { signJWT, verifyJWT } from '../utils/crypto'

const SECRET = 'test-secret'
const TTL = 7 * 24 * 60 * 60

async function call(path: string, token?: string): Promise<Response> {
  return app.fetch(
    new Request(`http://localhost${path}`, token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
    { DB: db, JWT_SECRET: SECRET },
  )
}

let db: LocalD1

describe('JWT 滑动续期（中间件）', () => {
  beforeEach(async () => {
    db = await createInMemoryD1()
    await db.prepare('INSERT INTO shops (id, name) VALUES (?, ?)').bind('shop-1', 'Shop 1').run()
    await db.prepare(
      "INSERT INTO admin_users (id, account_id, username, password_hash, is_super_admin) VALUES ('user-1', 'default', 'admin', 'hash', 1)"
    ).run()
  })

  it('新签发的 token（剩余超过一半有效期）不续期', async () => {
    const token = await signJWT({ sub: 'user-1', account_id: 'default', exp: Math.floor(Date.now() / 1000) + TTL }, SECRET)

    const res = await call('/api/shops', token)
    expect(res.status).toBe(200)
    expect(res.headers.get('X-Renewed-Token')).toBeNull()
  })

  it('剩余有效期不足一半时在响应头下发新 token：同 sub、重新计满 7 天、旧 token 仍有效', async () => {
    const now = Math.floor(Date.now() / 1000)
    const aging = await signJWT({ sub: 'user-1', account_id: 'default', exp: now + 3600 }, SECRET)

    const res = await call('/api/shops', aging)
    expect(res.status).toBe(200)
    const renewed = res.headers.get('X-Renewed-Token')
    expect(renewed).toBeTruthy()

    const payload = await verifyJWT(renewed as string, SECRET)
    expect(payload.sub).toBe('user-1')
    expect(payload.account_id).toBe('default')
    expect(payload.exp).toBeGreaterThanOrEqual(now + TTL - 5)

    // 旧 token 未被作废，仍能正常访问
    expect((await call('/api/shops', aging)).status).toBe(200)
  })

  it('过期 token 与缺失 token 返回 401 且不续期', async () => {
    const expired = await signJWT({ sub: 'user-1', account_id: 'default', exp: Math.floor(Date.now() / 1000) - 1 }, SECRET)
    expect((await call('/api/shops', expired)).status).toBe(401)
    expect((await call('/api/shops')).status).toBe(401)
  })
})
