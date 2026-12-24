import { afterEach, describe, expect, it, vi } from 'vitest'
import { upstreamFetch } from '../proxy'

describe('upstreamFetch（gxhy 上游中转绕行）', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  /** mock 需声明参数签名，mock.calls 才有可索引的类型 */
  const stubFetch = () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      void url
      void init
      return new Response('ok')
    })
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  it('未配置中转：直连原 URL，不加密钥头（本地开发行为不变）', async () => {
    const fetchMock = stubFetch()

    await upstreamFetch('https://gxhy1688.com/x.action', { method: 'POST', headers: { 'User-Agent': 'ua' } }, {})

    expect(fetchMock.mock.calls[0][0]).toBe('https://gxhy1688.com/x.action')
    const headers = new Headers(fetchMock.mock.calls[0][1]?.headers)
    expect(headers.get('x-proxy-secret')).toBeNull()
  })

  it('配置中转：gxhy 请求改打代理 URL（?url=原地址），带密钥头，其余 init 原样透传', async () => {
    const fetchMock = stubFetch()

    await upstreamFetch('https://gxhy1688.com/x.action', {
      method: 'POST', headers: { 'User-Agent': 'ua' }, body: 'cipher',
    }, { UPSTREAM_PROXY_URL: 'https://relay.example/', UPSTREAM_PROXY_SECRET: 's3cret' })

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://relay.example/?url=' + encodeURIComponent('https://gxhy1688.com/x.action'))
    const headers = new Headers(init?.headers)
    expect(headers.get('x-proxy-secret')).toBe('s3cret')
    expect(headers.get('User-Agent')).toBe('ua')
    expect(init?.body).toBe('cipher')
    expect(init?.method).toBe('POST')
  })

  it('白名单外域名（yxcapp 等带凭证站点）即使配置了中转也直连', async () => {
    const fetchMock = stubFetch()

    await upstreamFetch('https://yxcapp.cn/personProduct/V4/addProduct.action', { method: 'POST' }, {
      UPSTREAM_PROXY_URL: 'https://relay.example/', UPSTREAM_PROXY_SECRET: 's3cret',
    })

    expect(fetchMock.mock.calls[0][0]).toBe('https://yxcapp.cn/personProduct/V4/addProduct.action')
  })

  it('gxhy1688.com 的子域名同样走中转', async () => {
    const fetchMock = stubFetch()

    await upstreamFetch('https://img.gxhy1688.com/pic/1.jpg', {}, {
      UPSTREAM_PROXY_URL: 'https://relay.example/', UPSTREAM_PROXY_SECRET: 's3cret',
    })

    expect(fetchMock.mock.calls[0][0]).toContain('https://relay.example/?url=')
  })
})
