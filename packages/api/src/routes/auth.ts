import { Hono } from 'hono'
import { signJWT, hashPassword, TOKEN_TTL_SECONDS } from '../utils/crypto'
import type { AppEnv } from '../utils/account'

const auth = new Hono<AppEnv>()

interface LoginUser {
  id: string
  account_id: string
  username: string
  password_hash: string
  is_super_admin: number
  account_name: string
  account_disabled: number
}

auth.post('/login', async (c) => {
  const { username, password } = await c.req.json<{ username?: string; password?: string }>()
  const db = c.env.DB

  const user = await db.prepare(
    `SELECT u.id, u.account_id, u.username, u.password_hash, u.is_super_admin,
            a.name AS account_name, a.disabled AS account_disabled
     FROM admin_users u JOIN accounts a ON a.id = u.account_id
     WHERE u.username = ?`
  ).bind(username || '').first<LoginUser>()
  if (!user) {
    return c.json({ error: '用户名或密码错误' }, 401)
  }

  const hash = await hashPassword(password || '')
  if (hash !== user.password_hash) {
    return c.json({ error: '用户名或密码错误' }, 401)
  }
  if (user.account_disabled) {
    return c.json({ error: '账号已停用' }, 403)
  }

  const payload = { sub: user.id, account_id: user.account_id, exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS }
  const token = await signJWT(payload, c.env.JWT_SECRET)

  return c.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      account_id: user.account_id,
      is_super_admin: !!user.is_super_admin,
    },
    account: { id: user.account_id, name: user.account_name },
  })
})

auth.post('/setup', async (c) => {
  const db = c.env.DB
  const existing = await db.prepare('SELECT id FROM admin_users LIMIT 1').first()
  if (existing) {
    return c.json({ error: '管理员账号已存在' }, 400)
  }

  const { username, password } = await c.req.json<{ username?: string; password?: string }>()
  if (!username || !password) {
    return c.json({ error: '用户名和密码不能为空' }, 400)
  }

  const hash = await hashPassword(password)
  const id = crypto.randomUUID()
  await db.prepare("INSERT OR IGNORE INTO accounts (id, name) VALUES ('default', '默认账号')").run()
  await db.prepare(
    'INSERT INTO admin_users (id, account_id, username, password_hash, is_super_admin) VALUES (?, ?, ?, ?, 1)'
  ).bind(id, 'default', username, hash).run()

  return c.json({ message: '管理员账号创建成功' })
})

auth.get('/check', async (c) => {
  const db = c.env.DB
  const existing = await db.prepare('SELECT id FROM admin_users LIMIT 1').first()
  return c.json({ hasAdmin: !!existing })
})

auth.get('/me', async (c) => {
  const db = c.env.DB
  const userId = c.get('userId')
  const accountId = c.get('accountId')
  const row = await db.prepare(
    `SELECT u.id, u.username, u.account_id, u.is_super_admin,
            a.name AS account_name, a.disabled AS account_disabled
     FROM admin_users u JOIN accounts a ON a.id = u.account_id
     WHERE u.id = ? AND u.account_id = ?`
  ).bind(userId, accountId).first<{
    id: string
    username: string
    account_id: string
    is_super_admin: number
    account_name: string
    account_disabled: number
  }>()
  if (!row) {
    return c.json({ error: '用户不存在' }, 404)
  }
  return c.json({
    user: {
      id: row.id,
      username: row.username,
      account_id: row.account_id,
      is_super_admin: !!row.is_super_admin,
    },
    account: { id: row.account_id, name: row.account_name, disabled: !!row.account_disabled },
  })
})

export default auth
