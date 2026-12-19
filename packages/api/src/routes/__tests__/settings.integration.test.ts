import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import settingsRoutes from '../settings'
import productsRoutes from '../products'
import { createInMemoryD1, type LocalD1 } from '../../local-db'
import { fetchWithAccount } from './helpers'

let db: LocalD1

function call(route: Parameters<typeof fetchWithAccount>[0], accountId: string, path: string, options: { method?: string; body?: unknown } = {}): Promise<Response> {
  return fetchWithAccount(
    route,
    new Request(`http://localhost${path}`, {
      method: options.method || (options.body ? 'POST' : 'GET'),
      headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
      body: options.body ? JSON.stringify(options.body) : undefined,
    }),
    { DB: db },
    accountId,
  )
}

beforeEach(async () => {
  db = await createInMemoryD1()
  await db.prepare("INSERT INTO accounts (id, name) VALUES ('acc-a', 'Account A')").run()
  await db.prepare("INSERT INTO accounts (id, name) VALUES ('acc-b', 'Account B')").run()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('凭证设置', () => {
  it('admin 默认账号预置原硬编码凭证', async () => {
    const res = await call(settingsRoutes, 'default', '/credentials')
    expect(await res.json()).toEqual({
      yxcapp_holder: '79fdffdf554a48559b505e136a79d090',
      yxcapp_cookie: 'JSESSIONID=aa07b801-7111-4770-9939-64ce88359c6d',
      aliyizhan_cookie: 'JSESSIONID=81c44213-dfd9-49a0-8dda-6b8fe87bbe72',
      aliyizhan_equip_uuid: 'd6d91048-0b2d-3907-87f3-2807aeb5cc9a',
    })
  })

  it('按账号读写凭证，Cookie 自动补全 JSESSIONID= 前缀', async () => {
    const empty = await (await call(settingsRoutes, 'acc-a', '/credentials')).json()
    expect(empty).toEqual({
      yxcapp_holder: '',
      yxcapp_cookie: '',
      aliyizhan_cookie: '',
      aliyizhan_equip_uuid: '',
    })

    const save = await call(settingsRoutes, 'acc-a', '/credentials', {
      method: 'PUT',
      body: {
        yxcapp_holder: ' holder-a ',
        yxcapp_cookie: 'cookie-a',
        aliyizhan_cookie: 'JSESSIONID=ali-a',
        aliyizhan_equip_uuid: ' equip-a ',
      },
    })
    expect(save.status).toBe(200)

    const saved = await (await call(settingsRoutes, 'acc-a', '/credentials')).json()
    expect(saved).toEqual({
      yxcapp_holder: 'holder-a',
      yxcapp_cookie: 'JSESSIONID=cookie-a',
      aliyizhan_cookie: 'JSESSIONID=ali-a',
      aliyizhan_equip_uuid: 'equip-a',
    })

    // 账号隔离：其他账号看不到
    const other = await (await call(settingsRoutes, 'acc-b', '/credentials')).json()
    expect(other).toEqual({
      yxcapp_holder: '',
      yxcapp_cookie: '',
      aliyizhan_cookie: '',
      aliyizhan_equip_uuid: '',
    })
  })

  it('支持单字段保存，未传字段保持原值', async () => {
    await call(settingsRoutes, 'acc-a', '/credentials', {
      method: 'PUT',
      body: {
        yxcapp_holder: 'h',
        yxcapp_cookie: 'c1',
        aliyizhan_cookie: 'a1',
        aliyizhan_equip_uuid: 'e1',
      },
    })
    const res = await call(settingsRoutes, 'acc-a', '/credentials', {
      method: 'PUT',
      body: { yxcapp_cookie: 'c2' },
    })
    expect(res.status).toBe(200)
    const body = await res.json() as { credentials: Record<string, string> }
    expect(body.credentials).toEqual({
      yxcapp_holder: 'h',
      yxcapp_cookie: 'JSESSIONID=c2',
      aliyizhan_cookie: 'JSESSIONID=a1',
      aliyizhan_equip_uuid: 'e1',
    })

    const saved = await (await call(settingsRoutes, 'acc-a', '/credentials')).json()
    expect(saved).toEqual(body.credentials)
  })

  it('业务接口使用账号配置的 yxcapp 凭证发起请求', async () => {
    await db.prepare("INSERT INTO shops (id, account_id, name) VALUES ('shop-a', 'acc-a', 'Shop A')").run()
    await db.prepare(
      `INSERT INTO account_credentials (account_id, yxcapp_holder, yxcapp_cookie)
       VALUES ('acc-a', 'holder-custom', 'JSESSIONID=cookie-custom')`
    ).run()

    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      success: true,
      data: { info: { day_upload: '0', mouth_upload: '0' }, rows: [] },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)

    const res = await call(productsRoutes, 'acc-a', '/daily', { method: 'POST', body: { date: '2026-12-11' } })
    expect(res.status).toBe(200)

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toContain('getPersonProductByLabelAndKeyword')
    expect(JSON.parse(init.body as string)).toMatchObject({ holder: 'holder-custom' })
    expect((init.headers as Record<string, string>)['Cookie']).toBe('JSESSIONID=cookie-custom')
  })

  it('商品价格查询使用账号配置的 ali yizhan 凭证（cookie + equipUUID）', async () => {
    await db.prepare("INSERT INTO shops (id, account_id, name) VALUES ('shop-a', 'acc-a', 'Shop A')").run()
    await db.prepare(
      `INSERT INTO account_credentials (account_id, aliyizhan_cookie, aliyizhan_equip_uuid)
       VALUES ('acc-a', 'JSESSIONID=ali-custom', 'equip-custom')`
    ).run()

    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('productPrivateDetailsV2')) {
        return new Response(JSON.stringify({ success: true, data: { product: { price: 123 } } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response('not found', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const res = await call(productsRoutes, 'acc-a', '/', {
      method: 'POST',
      body: { shop_id: 'shop-a', name: 'P', sku: 'SKU-1', description: '无价格描述' },
    })
    expect(res.status).toBe(200)
    const body = await res.json() as { price: string }
    expect(body.price).toBe('123')

    const callArgs = fetchMock.mock.calls.find(([u]) => String(u).includes('productPrivateDetailsV2'))
    expect(callArgs).toBeTruthy()
    const [url, init] = callArgs as [string, RequestInit]
    expect(url).toContain('equipUUID=equip-custom')
    expect((init.headers as Record<string, string>)['cookie']).toBe('JSESSIONID=ali-custom')
  })
})
