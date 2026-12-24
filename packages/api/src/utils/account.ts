export type AuthVariables = {
  accountId: string
  userId: string
  isSuperAdmin: boolean
}

export type RouteEnv = {
  Bindings: {
    DB: D1Database
    /** gxhy1688 上游中转（上游封禁 Cloudflare 出口时经非 CF 出口转发），未配置时直连 */
    UPSTREAM_PROXY_URL?: string
    UPSTREAM_PROXY_SECRET?: string
  }
  Variables: AuthVariables
}

export type AppEnv = {
  Bindings: { DB: D1Database; JWT_SECRET: string }
  Variables: AuthVariables
}
