import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { postWxt, decodeWxtResponse } from '../wxt'
import { decryptToObject, encrypt } from '../crypto'

const KEY = 'wxtdefgabcdawn12'

describe('wxt 加密请求封装', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('请求体为 AES 加密后的参数，Content-Type 为 application/wxt', async () => {
    fetchMock.mockResolvedValue(wxtResponse({ success: true, data: null }))

    await postWxt('https://gxhy1688.com/test.action', { uid: 'u1', pageIndex: 0 })

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://gxhy1688.com/test.action')
    expect(init.method).toBe('POST')
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/wxt;charset=UTF-8' })
    // 发出的密文能解回原参数
    expect(decryptToObject(init.body as string, KEY)).toEqual({ uid: 'u1', pageIndex: 0 })
  })

  it('application/wxt 密文响应被解密为对象', async () => {
    fetchMock.mockResolvedValue(wxtResponse({ success: true, data: { rows: [1, 2] } }))

    const envelope = await postWxt('https://gxhy1688.com/test.action', {})

    expect(envelope).toEqual({ success: true, data: { rows: [1, 2] } })
  })

  it('application/json 明文响应直接解析', async () => {
    fetchMock.mockResolvedValue(new Response(
      JSON.stringify({ success: true, data: 'plain' }),
      { status: 200, headers: { 'Content-Type': 'application/json;charset=UTF-8' } },
    ))

    const envelope = await postWxt('https://gxhy1688.com/test.action', {})

    expect(envelope).toEqual({ success: true, data: 'plain' })
  })

  it('success=false 时抛出上游错误信息', async () => {
    fetchMock.mockResolvedValue(wxtResponse({ success: false, msg: '服务器繁忙' }))

    await expect(postWxt('https://gxhy1688.com/test.action', {}))
      .rejects.toThrow('服务器繁忙')
  })

  it('success=false 且无 msg 时使用默认错误信息', async () => {
    fetchMock.mockResolvedValue(wxtResponse({ success: false }))

    await expect(postWxt('https://gxhy1688.com/test.action', {}))
      .rejects.toThrow('上游接口返回错误')
  })

  it('请求带 User-Agent（gxhy1688 对无 UA 请求返回 500 明文错误，线上踩过）', async () => {
    fetchMock.mockResolvedValue(wxtResponse({ success: true, data: null }))

    await postWxt('https://gxhy1688.com/test.action', {})

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect((init.headers as Record<string, string>)['User-Agent']).toBeTruthy()
  })

  it('application/wxt 响应解密失败时，错误信息带 HTTP 状态与响应片段', async () => {
    // 实测场景：上游 500 时仍盖 application/wxt 头但返回明文错误 JSON
    const resp = new Response(
      '{"timestamp":"Dec 15, 2026","status":500,"error":"Internal Server Error","path":"/myStore/myStoreInfoV2.action"}',
      { status: 500, headers: { 'Content-Type': 'application/wxt;charset=UTF-8' } },
    )

    await expect(decodeWxtResponse(resp)).rejects.toThrow(/HTTP 500.*Internal Server Error/)
  })

  it('decodeWxtResponse 可独立解密已拿到的密文响应', async () => {
    const cipher = encrypt({ success: true, data: 1 }, KEY)
    const resp = new Response(cipher, {
      status: 200,
      headers: { 'Content-Type': 'application/wxt;charset=UTF-8' },
    })

    await expect(decodeWxtResponse(resp)).resolves.toEqual({ success: true, data: 1 })
  })
})

/** 构造一个 application/wxt 密文响应 */
function wxtResponse(envelope: Record<string, unknown>): Response {
  return new Response(encrypt(envelope, KEY), {
    status: 200,
    headers: { 'Content-Type': 'application/wxt;charset=UTF-8' },
  })
}
