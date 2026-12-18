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

  it('按标签/关键词/日期请求上游并入库', async () => {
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
      imported: 1,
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
    expect(body.items[0].product_id).toBeTruthy()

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

    const saved = await db.prepare('SELECT name, image_url, description, sku, price FROM products WHERE shop_id = ? AND sku = ?')
      .bind('shop-1', '1260856249').first<{ name: string; image_url: string; description: string; sku: string; price: string }>()
    expect(saved).toEqual({
      name: '标题',
      image_url: 'http://img/0.jpg',
      description: '商品描述',
      sku: '1260856249',
      price: '1400',
    })
  })

  it('同一店铺同一 sku 重复入库时更新而非新增', async () => {
    await db.prepare("INSERT INTO products (id, shop_id, name, sku, price) VALUES (?, ?, ?, ?, ?)")
      .bind('old-id', 'shop-1', '旧标题', '1260856249', '100').run()
    fetchMock.mockResolvedValue(upstreamResponse([upstreamRow()]))

    const res = await call({ shop_id: 'shop-1' })

    expect(res.status).toBe(200)
    const count = await db.prepare('SELECT COUNT(*) as cnt FROM products').first<{ cnt: number }>()
    expect(count?.cnt).toBe(1)
    const saved = await db.prepare('SELECT id, price FROM products WHERE sku = ?').bind('1260856249').first<{ id: string; price: string }>()
    expect(saved).toEqual({ id: 'old-id', price: '1400' })
  })

  it('选择标签时建立商品-标签关联', async () => {
    await db.prepare("INSERT INTO product_labels (label_id, label_name) VALUES (?, ?)").bind('3362625', '宝可梦').run()
    fetchMock.mockResolvedValue(upstreamResponse([upstreamRow()]))

    await call({ label_id: '3362625', shop_id: 'shop-1' })

    const relation = await db.prepare(
      `SELECT plr.label_id FROM product_label_relations plr
       JOIN products p ON p.id = plr.product_id WHERE p.sku = ?`
    ).bind('1260856249').first<{ label_id: string }>()
    expect(relation?.label_id).toBe('3362625')
  })

  it('标签在本地不存在时不建立关联', async () => {
    fetchMock.mockResolvedValue(upstreamResponse([upstreamRow()]))

    await call({ label_id: 'not-exist', shop_id: 'shop-1' })

    const count = await db.prepare('SELECT COUNT(*) as cnt FROM product_label_relations').first<{ cnt: number }>()
    expect(count?.cnt).toBe(0)
  })

  it('未传 shop_id 时入库到默认店铺（第一个）', async () => {
    fetchMock.mockResolvedValue(upstreamResponse([upstreamRow()]))

    const res = await call()

    expect(res.status).toBe(200)
    expect((await res.json() as { shop_id: string }).shop_id).toBe('shop-1')
    const saved = await db.prepare('SELECT shop_id FROM products WHERE sku = ?').bind('1260856249').first<{ shop_id: string }>()
    expect(saved?.shop_id).toBe('shop-1')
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
    expect(body.imported).toBe(2)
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

  it('缺少 code 的条目跳过入库', async () => {
    fetchMock.mockResolvedValue(upstreamResponse([upstreamRow({ code: '' })]))

    const body = await (await call()).json() as { imported: number; items: Record<string, unknown>[] }

    expect(body.imported).toBe(0)
    expect(body.items[0]).toMatchObject({ product_id: '', shop_id: '' })
    const count = await db.prepare('SELECT COUNT(*) as cnt FROM products').first<{ cnt: number }>()
    expect(count?.cnt).toBe(0)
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
    const saved = await db.prepare('SELECT name, price FROM products WHERE sku = ?').bind('code-3').first<{ name: string; price: string }>()
    expect(saved).toEqual({ name: 'code-3', price: '' })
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
})
