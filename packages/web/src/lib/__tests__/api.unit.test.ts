import { afterEach, describe, expect, it, vi } from 'vitest'
import { request } from '../api'

const FETCH = vi.fn()

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
  FETCH.mockReset()
})

describe('request 滑动续期', () => {
  it('响应带 X-Renewed-Token 时覆盖本地 token，后续请求用新 token', async () => {
    localStorage.setItem('token', 'old-token')
    FETCH
      .mockResolvedValueOnce(new Response('{"a":1}', { headers: { 'X-Renewed-Token': 'new-token' } }))
      .mockResolvedValueOnce(new Response('{"a":2}'))
    vi.stubGlobal('fetch', FETCH)

    await request<{ a: number }>('/stats/dashboard')
    expect(localStorage.getItem('token')).toBe('new-token')

    await request<{ a: number }>('/stats/dashboard')
    const secondHeaders = FETCH.mock.calls[1][1]?.headers as Record<string, string>
    expect(secondHeaders.Authorization).toBe('Bearer new-token')
  })

  it('响应不带续期头时本地 token 不变', async () => {
    localStorage.setItem('token', 'old-token')
    vi.stubGlobal('fetch', FETCH)
    FETCH.mockResolvedValue(new Response('{"a":1}'))

    await request<{ a: number }>('/stats/dashboard')
    expect(localStorage.getItem('token')).toBe('old-token')
  })
})

describe('request 错误响应携带状态码', () => {
  it('非 2xx 抛错时 error.status 为 HTTP 状态码（调用方据此区分 409 已搬运）', async () => {
    vi.stubGlobal('fetch', FETCH)
    FETCH.mockResolvedValue(new Response(JSON.stringify({ error: '该商品已搬运过' }), { status: 409 }))

    const err = await request('/transfer').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).toBe('该商品已搬运过')
    expect((err as { status?: number }).status).toBe(409)
  })
})
