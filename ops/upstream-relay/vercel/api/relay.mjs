/**
 * gxhy1688 上游中转（Vercel Function，Node.js runtime，Web Standard handler）。
 *
 * 部署：
 *   cd ops/upstream-relay/vercel
 *   npx vercel login
 *   npx vercel env add RELAY_SECRET production   # 或改下面的 SECRET 常量
 *   npx vercel --prod
 * 部署完地址是 https://<project>.vercel.app/api/relay
 *
 * 协议：GET/POST `.../api/relay?url=<encodeURIComponent(目标地址)>`，
 * 请求头 x-proxy-secret 校验通过后，按原 method/headers/body 转发，原样返回响应体。
 * 只换出口 IP，不解读内容（wxt 密文透传）。域名白名单外的请求一律 403。
 */

const SECRET = 'change-me-relay-secret'

const ALLOWED_HOSTS = ['gxhy1688.com']

function safeEqual(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

function hostAllowed(hostname) {
  return ALLOWED_HOSTS.some((h) => hostname === h || hostname.endsWith('.' + h))
}

async function handle(req) {
  const secret = process.env.RELAY_SECRET || SECRET
  if (!secret || secret === 'change-me-relay-secret') {
    return new Response('relay secret not configured', { status: 500 })
  }
  if (!safeEqual(req.headers.get('x-proxy-secret') || '', secret)) {
    return new Response('forbidden', { status: 403 })
  }

  const target = new URL(req.url).searchParams.get('url')
  if (!target) return new Response('missing ?url=', { status: 400 })
  let targetUrl
  try {
    targetUrl = new URL(target)
  } catch {
    return new Response('bad url', { status: 400 })
  }
  if (!hostAllowed(targetUrl.hostname)) {
    return new Response('host not allowed', { status: 403 })
  }

  const headers = new Headers(req.headers)
  headers.delete('x-proxy-secret')
  headers.delete('host')
  headers.delete('content-length')
  // hop-by-hop 头由 fetch 自行管理，部分运行时传入会报错
  headers.delete('connection')
  headers.delete('keep-alive')
  headers.delete('transfer-encoding')
  headers.delete('upgrade')

  // 读完整个请求体再转发：wxt 请求体很小，且部分带流体的 fetch 会被源站判为「服务器繁忙」
  const method = req.method.toUpperCase()
  const body = method === 'GET' || method === 'HEAD' ? undefined : new Uint8Array(await req.arrayBuffer())

  const upstream = await fetch(targetUrl, {
    method,
    headers,
    body,
    redirect: 'follow',
  })

  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      'content-type': upstream.headers.get('content-type') || 'application/octet-stream',
    },
  })
}

export default { fetch: handle }
