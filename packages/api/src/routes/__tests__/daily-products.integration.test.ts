import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import productsRoutes from '../products'
import { fetchWithAccount } from './helpers'
import { createInMemoryD1, type LocalD1 } from '../../local-db'

const API_URL = 'https://yxcapp.cn/personProduct/getPersonProductByLabelAndKeyword.action'

function upstreamRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'p-1',
    code: '1260856249',
    title: '标题',
    description: '商品描述',
    price: 1400,
    shopCode: '23923',
    createdTime: 1796795960000,
    pics: { picList: ['http://img/0.jpg'] },
    ...overrides,
  }
}

function upstreamResponse(rows: unknown[], info: Record<string, string> = {}) {
  return new Response(JSON.stringify({ success: true, data: { info, rows } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('POST /products/daily', () => {
  let db: LocalD1
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    db = await createInMemoryD1()
    await db.prepare("INSERT INTO shops (id, name) VALUES (?, ?)").bind('shop-1', 'Shop 1').run()
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const call = (body: Record<string, unknown> = {}, database: LocalD1 = db) =>
    fetchWithAccount(productsRoutes, new Request('http://localhost/daily', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }), { DB: database })

  it('按标签/关键词/日期请求上游，且只读不写库', async () => {
    fetchMock.mockResolvedValue(upstreamResponse([upstreamRow()], { day_upload: '12', mouth_upload: '30' }))

    const res = await call({
      label_id: '3362625',
      keyword: '宝可梦',
      date: '2026-12-09',
      page: 2,
      page_size: 15,
      shop_id: 'shop-1',
    })

    expect(res.status).toBe(200)
    const body = await res.json() as {
      items: Record<string, unknown>[]
      page: number
      page_size: number
      has_more: boolean
      imported: number
      shop_id: string
      info: { day_upload: string; mouth_upload: string }
    }
    expect(body).toMatchObject({
      page: 2,
      page_size: 15,
      has_more: false,
      imported: 0,
      shop_id: 'shop-1',
      info: { day_upload: '12', mouth_upload: '30' },
    })
    expect(body.items[0]).toMatchObject({
      id: 'p-1',
      shop_id: 'shop-1',
      code: '1260856249',
      title: '标题',
      description: '商品描述',
      price: 1400,
      imageUrl: 'http://img/0.jpg',
      imageUrls: ['http://img/0.jpg'],
      shopCode: '23923',
      createdTime: 1796795960000,
    })
    // 浏览列表不产生任何 D1 写入，未入库的商品 product_id 为空
    expect(body.items[0].product_id).toBe('')

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(API_URL)
    expect(JSON.parse(init.body as string)).toMatchObject({
      pageSize: 15,
      labelId: ['3362625'],
      keyword: '宝可梦',
      startTime: '2026-12-09',
      endTime: '2026-12-09',
      pageIndex: 1,
      holder: '79fdffdf554a48559b505e136a79d090',
    })

    // 列表只读：不写 products，也不写商品-标签关联
    const count = await db.prepare('SELECT COUNT(*) as cnt FROM products').first<{ cnt: number }>()
    expect(count?.cnt).toBe(0)
  })

  it('商品已在库中时回填其本地 id（供统计入口判断有无访问数据），且不改动已有行', async () => {
    await db.prepare("INSERT INTO products (id, shop_id, name, sku, price) VALUES (?, ?, ?, ?, ?)")
      .bind('old-id', 'shop-1', '旧标题', '1260856249', '100').run()
    fetchMock.mockResolvedValue(upstreamResponse([upstreamRow()]))

    const res = await call({ shop_id: 'shop-1' })

    expect(res.status).toBe(200)
    const body = await res.json() as { items: { product_id: string; code: string }[] }
    expect(body.items[0].product_id).toBe('old-id')
    // 只读取，不因浏览而更新名称/价格
    const saved = await db.prepare('SELECT id, name, price FROM products WHERE sku = ?').bind('1260856249')
      .first<{ id: string; name: string; price: string }>()
    expect(saved).toEqual({ id: 'old-id', name: '旧标题', price: '100' })
  })

  it('只按当前店铺匹配已有商品：其他店铺的同 sku 商品不回填', async () => {
    await db.prepare("INSERT INTO shops (id, name) VALUES (?, ?)").bind('shop-2', 'Shop 2').run()
    await db.prepare("INSERT INTO products (id, shop_id, name, sku) VALUES (?, ?, ?, ?)")
      .bind('other-id', 'shop-2', '别店商品', '1260856249').run()
    fetchMock.mockResolvedValue(upstreamResponse([upstreamRow()]))

    const res = await call({ shop_id: 'shop-1' })

    const body = await res.json() as { items: { product_id: string }[] }
    expect(body.items[0].product_id).toBe('')
  })

  it('一页内已入库与未入库的商品各得正确的 product_id', async () => {
    await db.prepare("INSERT INTO products (id, shop_id, name, sku) VALUES (?, ?, ?, ?)")
      .bind('id-a', 'shop-1', 'A', 'code-a').run()
    fetchMock.mockResolvedValue(upstreamResponse([
      upstreamRow({ id: 'p-a', code: 'code-a' }),
      upstreamRow({ id: 'p-b', code: 'code-b' }),
      upstreamRow({ id: 'p-c', code: 'code-c' }),
    ]))

    const body = await (await call({ shop_id: 'shop-1' })).json() as { items: { code: string; product_id: string }[] }

    expect(body.items.map((i) => [i.code, i.product_id])).toEqual([
      ['code-a', 'id-a'],
      ['code-b', ''],
      ['code-c', ''],
    ])
  })

  it('未传 shop_id 时使用默认店铺（第一个）', async () => {
    fetchMock.mockResolvedValue(upstreamResponse([upstreamRow()]))

    const res = await call()

    expect(res.status).toBe(200)
    expect((await res.json() as { shop_id: string }).shop_id).toBe('shop-1')
  })

  it('没有店铺时返回 400', async () => {
    const emptyDb = await createInMemoryD1()
    fetchMock.mockResolvedValue(upstreamResponse([upstreamRow()]))

    const res = await call({}, emptyDb)

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: '请先创建店铺' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('指定不存在的店铺时返回 400', async () => {
    fetchMock.mockResolvedValue(upstreamResponse([upstreamRow()]))

    const res = await call({ shop_id: 'no-such-shop' })

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: '请先创建店铺' })
  })

  it('返回条数等于 page_size 时 has_more 为 true', async () => {
    fetchMock.mockResolvedValue(upstreamResponse([upstreamRow(), upstreamRow({ id: 'p-2' })]))

    const body = await (await call({ page_size: 2 })).json() as { has_more: boolean; imported: number }

    expect(body.has_more).toBe(true)
    expect(body.imported).toBe(0)
  })

  it('缺省 date 时不加日期过滤（startTime/endTime 为空）且 labelId 为空数组', async () => {
    fetchMock.mockResolvedValue(upstreamResponse([]))

    const body = await (await call()).json() as { items: unknown[]; info: { day_upload: string; mouth_upload: string } }

    expect(body.items).toEqual([])
    expect(body.info).toEqual({ day_upload: '0', mouth_upload: '0' })
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(JSON.parse(init.body as string)).toMatchObject({
      labelId: [],
      startTime: '',
      endTime: '',
      pageIndex: 0,
    })
  })

  it('缺少 code 的条目 product_id 为空', async () => {
    fetchMock.mockResolvedValue(upstreamResponse([upstreamRow({ code: '' })]))

    const body = await (await call()).json() as { imported: number; items: Record<string, unknown>[] }

    expect(body.imported).toBe(0)
    expect(body.items[0]).toMatchObject({ product_id: '', shop_id: 'shop-1' })
  })

  it('返回上游商品的全部图片（供相册展示），首张作为封面', async () => {
    fetchMock.mockResolvedValue(upstreamResponse([
      upstreamRow({ pics: { picList: ['http://img/0.jpg', 'http://img/1.jpg', 'http://img/2.jpg'] } }),
    ]))

    const body = await (await call({ shop_id: 'shop-1' })).json() as { items: Record<string, unknown>[] }

    expect(body.items[0]).toMatchObject({
      imageUrl: 'http://img/0.jpg',
      imageUrls: ['http://img/0.jpg', 'http://img/1.jpg', 'http://img/2.jpg'],
    })
  })

  it('缺失的可选字段使用默认值', async () => {
    fetchMock.mockResolvedValue(upstreamResponse([{
      id: 'p-3',
      code: 'code-3',
      title: null,
      description: null,
      price: null,
      shopCode: null,
      createdTime: null,
      pics: null,
    }]))

    const body = await (await call()).json() as { items: Record<string, unknown>[] }

    expect(body.items[0]).toMatchObject({
      title: '',
      description: '',
      price: null,
      imageUrl: '',
      imageUrls: [],
      shopCode: '',
      createdTime: null,
    })
  })

  it('上游返回 success=false 时透传错误信息', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ success: false, msg: '服务器繁忙' }), { status: 200 }))

    const res = await call()

    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: '服务器繁忙' })
  })

  it('上游返回 success=false 且无错误信息时使用默认错误', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ success: false }), { status: 200 }))

    const res = await call()

    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: '上游商品接口返回错误' })
  })

  it('上游请求异常时返回 502', async () => {
    fetchMock.mockRejectedValue(new Error('network down'))

    const res = await call()

    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: '上游商品接口请求失败' })
  })

  // 请求一页商品，返回这次请求期间发出的全部 SQL 语句（每次单独 spy，避免调用记录累计）
  async function statementsForPage(pageSize: number): Promise<string[]> {
    const rows = Array.from({ length: pageSize }, (_, i) => upstreamRow({ id: `p-${i}`, code: `code-${i}` }))
    fetchMock.mockResolvedValue(upstreamResponse(rows))
    const prepare = vi.spyOn(db, 'prepare')
    try {
      await call({ shop_id: 'shop-1', page_size: pageSize })
      return prepare.mock.calls.map(([sql]) => sql)
    } finally {
      prepare.mockRestore()
    }
  }

  it('整页不写库：发出的全部是 SELECT', async () => {
    const statements = await statementsForPage(30)

    expect(statements.length).toBeGreaterThan(0)
    expect(statements.every((sql) => /^\s*SELECT/i.test(sql))).toBe(true)
  })

  it('查询次数不随页大小增长：固定 3 条，已入库商品用一次批量查询取回', async () => {
    const small = await statementsForPage(3)
    const large = await statementsForPage(30)

    // 逐条入库时每件商品是 1 写 + 2 次回查，30 件就是 90 条语句
    expect(small).toHaveLength(3)
    expect(large).toHaveLength(3)
    expect(large[0]).toMatch(/^\s*SELECT id FROM shops/)
    expect(large[1]).toMatch(/^\s*SELECT yxcapp_holder, yxcapp_cookie FROM account_credentials/)
    expect(large[2]).toMatch(/FROM products WHERE account_id = \? AND shop_id = \? AND sku IN \(\?(?:,\?){29}\)/)
  })
})
