import { decryptToObject, encrypt } from './crypto'

/** gxhy1688 / yxcapp 生态共用的响应加密 key（AES-128-ECB） */
export const WXT_KEY = 'wxtdefgabcdawn12'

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
export async function postWxt<T = unknown>(url: string, params: unknown): Promise<WxtEnvelope<T>> {
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/wxt;charset=UTF-8' },
    body: encrypt(params, WXT_KEY),
  })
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
  const parsed = contentType.includes('application/wxt')
    ? decryptToObject(text, WXT_KEY)
    : JSON.parse(text)
  return parsed as unknown as WxtEnvelope<T>
}
