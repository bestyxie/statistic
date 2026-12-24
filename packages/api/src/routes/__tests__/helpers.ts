import { Hono } from 'hono'
import type { RouteEnv } from '../../utils/account'

/** 路由测试辅助：给直接挂载的路由注入账号上下文（等价于线上鉴权中间件） */
export async function fetchWithAccount(
  route: Hono<RouteEnv>,
  req: Request,
  env: { DB: D1Database } & Pick<Partial<RouteEnv['Bindings']>, 'UPSTREAM_PROXY_URL' | 'UPSTREAM_PROXY_SECRET'>,
  accountId = 'default',
): Promise<Response> {
  const app = new Hono<RouteEnv>()
  app.use('*', async (c, next) => {
    c.set('accountId', accountId)
    c.set('userId', `user-${accountId}`)
    c.set('isSuperAdmin', accountId === 'default')
    await next()
  })
  app.route('/', route)
  return await app.fetch(req, env)
}
