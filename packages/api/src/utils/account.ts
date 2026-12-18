export type AuthVariables = {
  accountId: string
  userId: string
  isSuperAdmin: boolean
}

export type RouteEnv = {
  Bindings: { DB: D1Database }
  Variables: AuthVariables
}

export type AppEnv = {
  Bindings: { DB: D1Database; JWT_SECRET: string }
  Variables: AuthVariables
}
