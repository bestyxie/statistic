import { decryptToObject, encrypt } from './crypto'
import { upstreamFetch, type UpstreamProxyEnv } from './proxy'

/** gxhy1688 / yxcapp 生态共用的响应加密 key（AES-128-ECB） */
export const WXT_KEY = 'wxtdefgabcdawn12'

/**
 * gxhy1688 服务端对无 User-Agent 的请求直接 500（Content-Type 仍盖 application/wxt，
 * 正文却是明文错误 JSON，解密侧只能抛 Malformed UTF-8 data），所有请求必须带 UA。
 */
export const WXT_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

/** vendor 生态统一响应信封 */
export interface WxtEnvelope<T = unknown> {
  success: boolean
  code?: string | null
  msg?: string | null
  data?: T | null
}

/**
 * 向 gxhy1688 发加密 POST：请求体 AES 加密（application/wxt），
 * 响应按 Content-Type 自动解密或直读 JSON，success=false 时抛错。
 */
export async function postWxt<T = unknown>(url: string, params: unknown, env?: UpstreamProxyEnv): Promise<WxtEnvelope<T>> {
  const resp = await upstreamFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/wxt;charset=UTF-8', 'User-Agent': WXT_USER_AGENT },
    body: encrypt(params, WXT_KEY),
  }, env || {})
  const envelope = await decodeWxtResponse<T>(resp)
  if (!envelope.success) {
    throw new Error(envelope.msg || '上游接口返回错误')
  }
  return envelope
}

/** 按 Content-Type 判定密文/明文并解析成信封（不做 success 校验） */
export async function decodeWxtResponse<T = unknown>(resp: Response): Promise<WxtEnvelope<T>> {
  const text = await resp.text()
  const contentType = resp.headers.get('content-type') || ''
  let parsed: Record<string, unknown>
  if (contentType.includes('application/wxt')) {
    try {
      parsed = decryptToObject(text, WXT_KEY)
    } catch {
      // 上游出错时可能仍盖 application/wxt 头但返回明文（如无 UA 被打 500），
      // 报出可定位的错误，而不是透出 crypto-js 的「Malformed UTF-8 data」
      throw new Error(`上游响应无法解密(HTTP ${resp.status})：${text.slice(0, 120)}`)
    }
  } else {
    parsed = JSON.parse(text)
  }
  return parsed as unknown as WxtEnvelope<T>
}
