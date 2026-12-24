/** 上游中转配置（gxhy1688 长期封禁 Cloudflare Workers 出口段，本地与其他出口均正常） */
export interface UpstreamProxyEnv {
  /** 中转服务地址（如 Deno Deploy 上的转发函数），未配置时所有请求直连 */
  UPSTREAM_PROXY_URL?: string
  /** 中转服务校验密钥，随 x-proxy-secret 头发送 */
  UPSTREAM_PROXY_SECRET?: string
}

/** 允许经中转的域名（yxcapp 走用户凭证，绝不出站） */
const PROXY_ALLOWED_HOSTS = ['gxhy1688.com']

function isProxiableHost(hostname: string): boolean {
  return PROXY_ALLOWED_HOSTS.some((h) => hostname === h || hostname.endsWith('.' + h))
}

/**
 * gxhy1688 上游请求包装：配置了中转时改打 `代理?url=原地址`（原请求头/体原样透传，附密钥头），
 * 未配置或域名不在白名单时直连。中转只换出口 IP，不解读密文内容。
 */
export function upstreamFetch(url: string, init: RequestInit, env: UpstreamProxyEnv): Promise<Response> {
  if (!env.UPSTREAM_PROXY_URL || !isProxiableHost(new URL(url).hostname)) {
    return fetch(url, init)
  }
  const headers = new Headers(init.headers)
  if (env.UPSTREAM_PROXY_SECRET) headers.set('x-proxy-secret', env.UPSTREAM_PROXY_SECRET)
  return fetch(`${env.UPSTREAM_PROXY_URL}?url=${encodeURIComponent(url)}`, { ...init, headers })
}
