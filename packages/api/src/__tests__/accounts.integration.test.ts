import { beforeEach, describe, expect, it } from 'vitest'
import app from '../index'
import { createInMemoryD1, type LocalD1 } from '../local-db'

const SECRET = 'test-secret'
let db: LocalD1

async function call(
  path: string,
  options: { method?: string; body?: unknown; token?: string } = {},
): Promise<Response> {
  const method = options.method || (options.body ? 'POST' : 'GET')
  return app.fetch(
    new Request(`http://localhost${path}`, {
      method,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    }),
    { DB: db, JWT_SECRET: SECRET },
  )
}

async function login(username: string, password: string): Promise<{ token: string; user: { account_id: string; is_super_admin: boolean }; account: { id: string; name: string } }> {
  const res = await call('/api/auth/login', { body: { username, password } })
  expect(res.status).toBe(200)
  return await res.json()
}

describe('账号与鉴权', () => {
  beforeEach(async () => {
    db = await createInMemoryD1()
  })

  it('setup 创建默认账号超级管理员，登录与 /auth/me 返回账号信息', async () => {
    const setup = await call('/api/auth/setup', { body: { username: 'admin', password: 'pw' } })
    expect(setup.status).toBe(200)

    const data = await login('admin', 'pw')
    expect(data.user.account_id).toBe('default')
    expect(data.user.is_super_admin).toBe(true)
    expect(data.account).toEqual({ id: 'default', name: '默认账号' })

    const me = await call('/api/auth/me', { token: data.token })
    expect(me.status).toBe(200)
    expect(await me.json()).toEqual({
      user: { id: expect.any(String), username: 'admin', account_id: 'default', is_super_admin: true },
      account: { id: 'default', name: '默认账号', disabled: false },
    })
  })

  it('用户名或密码错误返回 401', async () => {
    await call('/api/auth/setup', { body: { username: 'admin', password: 'pw' } })
    expect((await call('/api/auth/login', { body: { username: 'admin', password: 'bad' } })).status).toBe(401)
    expect((await call('/api/auth/login', { body: { username: 'nobody', password: 'pw' } })).status).toBe(401)
  })

  it('超级管理员可创建/改名/重置密码/停用启用账号', async () => {
    await call('/api/auth/setup', { body: { username: 'admin', password: 'pw' } })
    const { token } = await login('admin', 'pw')

    // 创建
    const createRes = await call('/api/accounts', { token, body: { name: '二号账号', username: 'user2', password: 'pw2' } })
    expect(createRes.status).toBe(200)
    const created = await createRes.json() as { id: string; name: string; username: string }
    expect(created.name).toBe('二号账号')

    // 新账号登录，非超级管理员
    const user2 = await login('user2', 'pw2')
    expect(user2.user.account_id).toBe(created.id)
    expect(user2.user.is_super_admin).toBe(false)

    // 列表包含账号与唯一用户名
    const listRes = await call('/api/accounts', { token })
    const list = await listRes.json() as { id: string; name: string; username: string; disabled: number }[]
    expect(list.map((a) => a.username).sort()).toEqual(['admin', 'user2'])

    // 非超级管理员访问账号管理 403
    expect((await call('/api/accounts', { token: user2.token })).status).toBe(403)

    // 改名
    expect((await call(`/api/accounts/${created.id}`, { token, method: 'PUT', body: { name: '新名字' } })).status).toBe(200)
    expect((await call(`/api/accounts/${created.id}`, { token, method: 'PUT', body: { name: '  ' } })).status).toBe(400)

    // 重置密码
    expect((await call(`/api/accounts/${created.id}/reset-password`, { token, body: { password: 'newpw' } })).status).toBe(200)
    expect((await call('/api/auth/login', { body: { username: 'user2', password: 'pw2' } })).status).toBe(401)
    await login('user2', 'newpw')

    // 停用后不能登录，已签发 token 也失效
    const toggle = await call(`/api/accounts/${created.id}/toggle-disabled`, { token, body: {} })
    expect(toggle.status).toBe(200)
    expect((await call('/api/auth/login', { body: { username: 'user2', password: 'newpw' } })).status).toBe(403)
    expect((await call('/api/shops', { token: user2.token })).status).toBe(403)

    // 重新启用
    await call(`/api/accounts/${created.id}/toggle-disabled`, { token, body: {} })
    await login('user2', 'newpw')
    expect((await call('/api/shops', { token: user2.token })).status).toBe(200)
  })

  it('重复用户名与空字段创建返回 400，不能停用超级管理员账号', async () => {
    await call('/api/auth/setup', { body: { username: 'admin', password: 'pw' } })
    const { token } = await login('admin', 'pw')

    expect((await call('/api/accounts', { token, body: { name: '', username: 'u', password: 'p' } })).status).toBe(400)
    expect((await call('/api/accounts', { token, body: { name: 'A', username: 'admin', password: 'p' } })).status).toBe(400)

    const disableSelf = await call('/api/accounts/default/toggle-disabled', { token, body: {} })
    expect(disableSelf.status).toBe(400)
    expect((await disableSelf.json() as { error: string }).error).toBe('不能停用超级管理员账号')
  })

  it('token 缺少 account_id 时无效', async () => {
    await call('/api/auth/setup', { body: { username: 'admin', password: 'pw' } })
    const { signJWT } = await import('../utils/crypto')
    const token = await signJWT({ sub: 'x', account_id: '', exp: Math.floor(Date.now() / 1000) + 3600 }, SECRET)
    expect((await call('/api/shops', { token })).status).toBe(401)
  })
})
