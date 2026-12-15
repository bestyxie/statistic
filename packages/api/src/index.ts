import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { verifyJWT, signJWT, RENEWAL_THRESHOLD_SECONDS, TOKEN_TTL_SECONDS } from './utils/crypto'
import authRoutes from './routes/auth'
import shopRoutes from './routes/shops'
import productRoutes from './routes/products'
import statsRoutes from './routes/stats'
import supplierRoutes from './routes/suppliers'
import labelRoutes from './routes/labels'
import transferRoutes from './routes/transfer'

type Bindings = {
  DB: D1Database
  JWT_SECRET: string
}

const app = new Hono<{ Bindings: Bindings }>().basePath('/api')

// 跨域部署时浏览器默认只能读到简单响应头，暴露续期头给前端
app.use('*', cors({ exposeHeaders: ['X-Renewed-Token'] }))

// Global error handler
app.onError((err, c) => {
  console.error(err)
  return c.json({ error: err.message, stack: err.stack?.slice(0, 200) }, 500)
})

// Auth routes (public)
app.route('/auth', authRoutes)

// JWT auth middleware
app.use('*', async (c, next) => {
  const path = new URL(c.req.url).pathname
  if (path.startsWith('/api/auth')) return next()

  const header = c.req.header('Authorization')
  if (!header || !header.startsWith('Bearer ')) {
    return c.json({ error: '未登录' }, 401)
  }

  try {
    const token = header.slice(7)
    const payload = await verifyJWT(token, c.env.JWT_SECRET)
    await next()
    // 滑动续期：剩余有效期不足一半时下发新 token（重新计满），
    // 前端收到响应后覆盖本地存储。旧 token 不作废，多端各自续
    if (payload.exp - Math.floor(Date.now() / 1000) < RENEWAL_THRESHOLD_SECONDS) {
      const renewed = await signJWT(
        { sub: payload.sub, exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS },
        c.env.JWT_SECRET,
      )
      c.header('X-Renewed-Token', renewed)
    }
  } catch {
    return c.json({ error: '登录已过期，请重新登录' }, 401)
  }
})

// Protected routes
app.route('/shops', shopRoutes)
app.route('/products', productRoutes)
app.route('/stats', statsRoutes)
app.route('/suppliers', supplierRoutes)
app.route('/labels', labelRoutes)
app.route('/transfer', transferRoutes)

export default app
