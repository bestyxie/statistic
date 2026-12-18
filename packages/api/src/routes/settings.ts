import { Hono } from 'hono'
import { normalizeCookie } from '../utils/credentials'
import type { RouteEnv } from '../utils/account'

const settings = new Hono<RouteEnv>()

interface CredentialsRow {
  yxcapp_holder: string
  yxcapp_cookie: string
  aliyizhan_cookie: string
  aliyizhan_equip_uuid: string
}

// 获取当前账号的第三方凭证（未设置返回空字符串，网络请求时回退系统默认）
settings.get('/credentials', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const row = await db.prepare(
    `SELECT yxcapp_holder, yxcapp_cookie, aliyizhan_cookie, aliyizhan_equip_uuid
     FROM account_credentials WHERE account_id = ?`
  ).bind(accountId).first<CredentialsRow>()
  return c.json({
    yxcapp_holder: row?.yxcapp_holder || '',
    yxcapp_cookie: row?.yxcapp_cookie || '',
    aliyizhan_cookie: row?.aliyizhan_cookie || '',
    aliyizhan_equip_uuid: row?.aliyizhan_equip_uuid || '',
  })
})

// 保存当前账号的第三方凭证
settings.put('/credentials', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const body = await c.req.json<{
    yxcapp_holder?: unknown
    yxcapp_cookie?: unknown
    aliyizhan_cookie?: unknown
    aliyizhan_equip_uuid?: unknown
  }>()
  const holder = typeof body.yxcapp_holder === 'string' ? body.yxcapp_holder.trim() : ''
  const yxcappCookie = normalizeCookie(body.yxcapp_cookie)
  const aliyizhanCookie = normalizeCookie(body.aliyizhan_cookie)
  const equipUuid = typeof body.aliyizhan_equip_uuid === 'string' ? body.aliyizhan_equip_uuid.trim() : ''

  await db.prepare(
    `INSERT INTO account_credentials (account_id, yxcapp_holder, yxcapp_cookie, aliyizhan_cookie, aliyizhan_equip_uuid, updated_at)
     VALUES (?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(account_id) DO UPDATE SET
       yxcapp_holder = excluded.yxcapp_holder,
       yxcapp_cookie = excluded.yxcapp_cookie,
       aliyizhan_cookie = excluded.aliyizhan_cookie,
       aliyizhan_equip_uuid = excluded.aliyizhan_equip_uuid,
       updated_at = datetime('now')`
  ).bind(accountId, holder, yxcappCookie, aliyizhanCookie, equipUuid).run()

  return c.json({ message: '保存成功' })
})

export default settings
