import { Hono } from 'hono'
import type { RouteEnv } from '../utils/account'

const shops = new Hono<RouteEnv>()

shops.get('/', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const result = await db.prepare('SELECT * FROM shops WHERE account_id = ? ORDER BY created_at DESC').bind(accountId).all()
  return c.json(result.results)
})

shops.post('/', async (c) => {
  const { name, platform } = await c.req.json()
  const id = crypto.randomUUID()
  const db = c.env.DB
  const accountId = c.get('accountId')
  await db.prepare('INSERT INTO shops (id, account_id, name, platform) VALUES (?, ?, ?, ?)').bind(id, accountId, name, platform || '').run()
  return c.json({ id, name, platform })
})

shops.put('/:id', async (c) => {
  const { name, platform } = await c.req.json()
  const db = c.env.DB
  const accountId = c.get('accountId')
  await db.prepare('UPDATE shops SET name = ?, platform = ?, updated_at = datetime("now") WHERE id = ? AND account_id = ?')
    .bind(name, platform || '', c.req.param('id'), accountId).run()
  return c.json({ message: '更新成功' })
})

shops.delete('/:id', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  await db.prepare('DELETE FROM shops WHERE id = ? AND account_id = ?').bind(c.req.param('id'), accountId).run()
  return c.json({ message: '删除成功' })
})

export default shops
