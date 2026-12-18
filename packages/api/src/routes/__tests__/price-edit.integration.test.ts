import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import productsRoutes from '../products'
import { fetchWithAccount } from './helpers'
import { createInMemoryD1, type LocalD1 } from '../../local-db'

// 契约见 docs/research/2026-12-16-yxcapp-product-edit-api.md：
// updateByAlbum 最小 payload 改价（id/code/price/gVos），规格整组回传仅改价
const YXC_DETAIL = 'https://yxcapp.cn/personProduct/getPersonProduct.action?marketCode=gz'
const YXC_UPDATE = 'https://yxcapp.cn/personProduct/updateByAlbum.action?marketCode=gz'

function yxcJson(payload: Record<string, unknown>): Response {
  return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json;charset=UTF-8' } })
}

async function callPrice(db: LocalD1, productId: string, price: unknown) {
  return fetchWithAccount(productsRoutes, new Request(`http://localhost/${productId}/price`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ price }),
  }), { DB: db })
}

describe('POST /products/:id/price（改价）', () => {
  let db: LocalD1
  const fetchMock = vi.fn()

  beforeEach(async () => {
    db = await createInMemoryD1()
    await db.prepare("INSERT INTO shops (id, name) VALUES (?, ?)").bind('shop-1', 'Shop 1').run()
    await db.prepare("INSERT INTO products (id, shop_id, name, sku, price) VALUES (?, ?, ?, ?, ?)")
      .bind('p-A', 'shop-1', 'A', '1165578169', '160').run()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('改价成功：按 sku 读源站拿 pid 与原规格，整组仅改价回传，D1 价格同步', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === YXC_DETAIL) return yxcJson({
        success: true,
        data: {
          id: 'pid-uuid-1', code: '1165578169', price: 160,
          gVos: [{ id: 'spec-1', goodsCode: '1165578169', specName: '默认规格', specGoodsPrice: 160, specGoodsStorage: 88, sort: 0 }],
        },
      })
      if (url === YXC_UPDATE) return yxcJson({ success: true, data: null })
      throw new Error('unexpected ' + url)
    })

    const res = await callPrice(db, 'p-A', 128)

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ price: 128 })

    // 第一跳：按 sku 点查源站商品
    const detailCall = fetchMock.mock.calls.find(([u]) => String(u) === YXC_DETAIL) as [string, RequestInit]
    expect(JSON.parse(detailCall[1].body as string)).toEqual({ code: '1165578169' })

    // 第二跳：updateByAlbum 整组回传，仅 specGoodsPrice 变化（规格名/库存原样）
    const updCall = fetchMock.mock.calls.find(([u]) => String(u) === YXC_UPDATE) as [string, RequestInit]
    expect(JSON.parse(updCall[1].body as string)).toEqual({
      id: 'pid-uuid-1', code: '1165578169', price: 128,
      gVos: [{ id: 'spec-1', goodsCode: '1165578169', specName: '默认规格', specGoodsPrice: 128, specGoodsStorage: 88, sort: 0 }],
    })

    // D1 本地价格同步
    const row = await db.prepare('SELECT price FROM products WHERE id = ?').bind('p-A').first<{ price: string }>()
    expect(row?.price).toBe('128')
  })

  it('多规格商品每条规格都改为新价', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === YXC_DETAIL) return yxcJson({
        success: true,
        data: {
          id: 'pid-2',
          gVos: [
            { id: 's1', specName: '黑色', specGoodsPrice: 100, specGoodsStorage: 5 },
            { id: 's2', specName: '白色', specGoodsPrice: 120, specGoodsStorage: 6 },
          ],
        },
      })
      if (url === YXC_UPDATE) return yxcJson({ success: true, data: null })
      throw new Error('unexpected ' + url)
    })

    const res = await callPrice(db, 'p-A', 99)

    expect(res.status).toBe(200)
    const updCall = fetchMock.mock.calls.find(([u]) => String(u) === YXC_UPDATE) as [string, RequestInit]
    const body = JSON.parse(updCall[1].body as string) as { gVos: { specName: string; specGoodsPrice: number; specGoodsStorage: number }[] }
    expect(body.gVos).toEqual([
      { id: 's1', specName: '黑色', specGoodsPrice: 99, specGoodsStorage: 5 },
      { id: 's2', specName: '白色', specGoodsPrice: 99, specGoodsStorage: 6 },
    ])
  })

  it('源站无规格时用默认规格兜底', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === YXC_DETAIL) return yxcJson({ success: true, data: { id: 'pid-3', gVos: [] } })
      if (url === YXC_UPDATE) return yxcJson({ success: true, data: null })
      throw new Error('unexpected ' + url)
    })

    const res = await callPrice(db, 'p-A', 88)

    expect(res.status).toBe(200)
    const updCall = fetchMock.mock.calls.find(([u]) => String(u) === YXC_UPDATE) as [string, RequestInit]
    expect(JSON.parse(updCall[1].body as string).gVos).toEqual([
      { specName: '默认规格', specGoodsPrice: 88, specGoodsStorage: 99 },
    ])
  })

  it('商品不存在返回 404', async () => {
    const res = await callPrice(db, 'nope', 100)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: '商品不存在' })
  })

  it('没有源站编码（sku 为空）返回 400，不调源站', async () => {
    await db.prepare("INSERT INTO products (id, shop_id, name, sku, price) VALUES (?, ?, ?, ?, ?)")
      .bind('p-B', 'shop-1', 'B', '', '50').run()

    const res = await callPrice(db, 'p-B', 100)

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: '该商品没有源站编码，无法改价' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([0, -5, 'abc', null])('非法价格 %s 返回 400', async (bad) => {
    const res = await callPrice(db, 'p-A', bad)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: '价格必须是正数' })
  })

  it('源站商品查询失败透传 msg 返回 502', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input) === YXC_DETAIL) return yxcJson({ success: false, msg: '您查询的产品不存在！' })
      throw new Error('unexpected')
    })

    const res = await callPrice(db, 'p-A', 100)

    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: '您查询的产品不存在！' })
  })

  it('源站改价被拒（服务器繁忙）透传 msg 返回 502，D1 不动', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === YXC_DETAIL) return yxcJson({ success: true, data: { id: 'pid-1', gVos: [] } })
      if (url === YXC_UPDATE) return yxcJson({ success: false, msg: '服务器繁忙，请稍后再试！' })
      throw new Error('unexpected ' + url)
    })

    const res = await callPrice(db, 'p-A', 100)

    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: '服务器繁忙，请稍后再试！' })
    const row = await db.prepare('SELECT price FROM products WHERE id = ?').bind('p-A').first<{ price: string }>()
    expect(row?.price).toBe('160')
  })

  it('源站请求异常返回 502', async () => {
    fetchMock.mockRejectedValue(new Error('fetch failed'))

    const res = await callPrice(db, 'p-A', 100)

    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: '源站接口请求失败' })
  })
})
