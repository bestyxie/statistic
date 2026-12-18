import { Hono } from 'hono'
import { hashPassword } from '../utils/crypto'
import type { RouteEnv } from '../utils/account'

const accounts = new Hono<RouteEnv>()

// 账号列表（含唯一登录用户名）
accounts.get('/', async (c) => {
  if (!c.get('isSuperAdmin')) return c.json({ error: '无权限' }, 403)
  const db = c.env.DB
  const result = await db.prepare(
    `SELECT a.id, a.name, a.disabled, a.created_at, a.updated_at,
            u.username, u.is_super_admin
     FROM accounts a LEFT JOIN admin_users u ON u.account_id = a.id
     ORDER BY a.created_at DESC`
  ).all()
  return c.json(result.results)
})

// 新建账号（同时创建该账号唯一的登录用户）
accounts.post('/', async (c) => {
  if (!c.get('isSuperAdmin')) return c.json({ error: '无权限' }, 403)
  const { name, username, password } = await c.req.json<{ name?: string; username?: string; password?: string }>()
  const accountName = (name || '').trim()
  const loginName = (username || '').trim()
  if (!accountName || !loginName || !password) {
    return c.json({ error: '账号名、用户名和密码不能为空' }, 400)
  }

  const db = c.env.DB
  const existing = await db.prepare('SELECT id FROM admin_users WHERE username = ?').bind(loginName).first()
  if (existing) {
    return c.json({ error: '用户名已存在' }, 400)
  }

  const accountId = crypto.randomUUID()
  const userId = crypto.randomUUID()
  const hash = await hashPassword(password)
  await db.prepare('INSERT INTO accounts (id, name) VALUES (?, ?)').bind(accountId, accountName).run()
  await db.prepare('INSERT INTO account_credentials (account_id) VALUES (?)').bind(accountId).run()
  try {
    await db.prepare(
      'INSERT INTO admin_users (id, account_id, username, password_hash, is_super_admin) VALUES (?, ?, ?, ?, 0)'
    ).bind(userId, accountId, loginName, hash).run()
  } catch {
    await db.prepare('DELETE FROM accounts WHERE id = ?').bind(accountId).run()
    return c.json({ error: '创建用户失败' }, 500)
  }

  return c.json({ id: accountId, name: accountName, username: loginName })
})

// 修改账号名
accounts.put('/:id', async (c) => {
  if (!c.get('isSuperAdmin')) return c.json({ error: '无权限' }, 403)
  const { name } = await c.req.json<{ name?: string }>()
  const accountName = (name || '').trim()
  if (!accountName) return c.json({ error: '账号名不能为空' }, 400)
  const db = c.env.DB
  const id = c.req.param('id')
  const exists = await db.prepare('SELECT id FROM accounts WHERE id = ?').bind(id).first()
  if (!exists) return c.json({ error: '账号不存在' }, 404)
  await db.prepare("UPDATE accounts SET name = ?, updated_at = datetime('now') WHERE id = ?").bind(accountName, id).run()
  return c.json({ message: '更新成功' })
})

// 重置账号登录密码
accounts.post('/:id/reset-password', async (c) => {
  if (!c.get('isSuperAdmin')) return c.json({ error: '无权限' }, 403)
  const { password } = await c.req.json<{ password?: string }>()
  if (!password) return c.json({ error: '密码不能为空' }, 400)
  const db = c.env.DB
  const id = c.req.param('id')
  const exists = await db.prepare('SELECT id FROM accounts WHERE id = ?').bind(id).first()
  if (!exists) return c.json({ error: '账号不存在' }, 404)
  const hash = await hashPassword(password)
  await db.prepare('UPDATE admin_users SET password_hash = ? WHERE account_id = ?').bind(hash, id).run()
  return c.json({ message: '密码已重置' })
})

// 停用/启用账号（超级管理员账号不可停用）
accounts.post('/:id/toggle-disabled', async (c) => {
  if (!c.get('isSuperAdmin')) return c.json({ error: '无权限' }, 403)
  const db = c.env.DB
  const id = c.req.param('id')
  const row = await db.prepare(
    `SELECT a.id, a.disabled, u.is_super_admin
     FROM accounts a LEFT JOIN admin_users u ON u.account_id = a.id
     WHERE a.id = ?`
  ).bind(id).first<{ id: string; disabled: number; is_super_admin: number | null }>()
  if (!row) return c.json({ error: '账号不存在' }, 404)
  if (!row.disabled && (row.is_super_admin || id === c.get('accountId'))) {
    return c.json({ error: '不能停用超级管理员账号' }, 400)
  }
  const next = row.disabled ? 0 : 1
  await db.prepare("UPDATE accounts SET disabled = ?, updated_at = datetime('now') WHERE id = ?").bind(next, id).run()
  return c.json({ disabled: !!next })
})

export default accounts
