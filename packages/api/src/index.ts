import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { verifyJWT, signJWT, RENEWAL_THRESHOLD_SECONDS, TOKEN_TTL_SECONDS } from './utils/crypto'
import type { AppEnv } from './utils/account'
import authRoutes from './routes/auth'
import shopRoutes from './routes/shops'
import productRoutes from './routes/products'
import statsRoutes from './routes/stats'
import supplierRoutes from './routes/suppliers'
import labelRoutes from './routes/labels'
import transferRoutes from './routes/transfer'
import accountsRoutes from './routes/accounts'
import settingsRoutes from './routes/settings'

const app = new Hono<AppEnv>().basePath('/api')

// 跨域部署时浏览器默认只能读到简单响应头，暴露续期头给前端
app.use('*', cors({ exposeHeaders: ['X-Renewed-Token'] }))

// Global error handler
app.onError((err, c) => {
  console.error(err)
  return c.json({ error: err.message, stack: err.stack?.slice(0, 200) }, 500)
})

// /transfer/source/probe 为临时诊断端点（排查生产源列表排序），定位后连同白名单条目一起删除
const PUBLIC_AUTH_PATHS = new Set(['/api/auth/login', '/api/auth/setup', '/api/auth/check', '/api/transfer/source/probe'])

// JWT auth middleware
app.use('*', async (c, next) => {
  const path = new URL(c.req.url).pathname
  if (PUBLIC_AUTH_PATHS.has(path)) return next()

  const header = c.req.header('Authorization')
  if (!header || !header.startsWith('Bearer ')) {
    return c.json({ error: '未登录' }, 401)
  }

  try {
    const token = header.slice(7)
    const payload = await verifyJWT(token, c.env.JWT_SECRET)
    if (!payload.account_id) {
      return c.json({ error: '登录已过期，请重新登录' }, 401)
    }

    const row = await c.env.DB.prepare(
      `SELECT u.is_super_admin, a.disabled
       FROM admin_users u JOIN accounts a ON a.id = u.account_id
       WHERE u.id = ? AND u.account_id = ?`
    ).bind(payload.sub, payload.account_id).first<{ is_super_admin: number; disabled: number }>()
    if (!row) {
      return c.json({ error: '登录已过期，请重新登录' }, 401)
    }
    if (row.disabled) {
      return c.json({ error: '账号已停用' }, 403)
    }

    c.set('accountId', payload.account_id)
    c.set('userId', payload.sub)
    c.set('isSuperAdmin', !!row.is_super_admin)

    await next()
    // 滑动续期：剩余有效期不足一半时下发新 token（重新计满），
    // 前端收到响应后覆盖本地存储。旧 token 不作废，多端各自续
    if (payload.exp - Math.floor(Date.now() / 1000) < RENEWAL_THRESHOLD_SECONDS) {
      const renewed = await signJWT(
        { sub: payload.sub, account_id: payload.account_id, exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS },
        c.env.JWT_SECRET,
      )
      c.header('X-Renewed-Token', renewed)
    }
  } catch {
    return c.json({ error: '登录已过期，请重新登录' }, 401)
  }
})

// Protected routes
app.route('/auth', authRoutes)
app.route('/shops', shopRoutes)
app.route('/products', productRoutes)
app.route('/stats', statsRoutes)
app.route('/suppliers', supplierRoutes)
app.route('/labels', labelRoutes)
app.route('/transfer', transferRoutes)
app.route('/accounts', accountsRoutes)
app.route('/settings', settingsRoutes)

export default app
