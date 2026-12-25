import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import productsRoutes from '../products'
import { fetchWithAccount } from './helpers'
import { createInMemoryD1, type LocalD1 } from '../../local-db'

const STICK_URL = 'https://yxcapp.cn/personProduct/V3/stickArrayPersonProduct.action'
const DETAIL_URL = 'https://yxcapp.cn/personProduct/getPersonProduct.action?marketCode=gz'
const UPDATE_PRICE_URL = 'https://yxcapp.cn/personProduct/updateByAlbum.action?marketCode=gz'

// 与线上一致：源站商品 id 在图片地址的倒数第二段，与商品 code 不是同一个标识
const IMG_A = 'http://img/person/uid/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/0.jpg'
const IMG_B = 'http://img/person/uid/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/1.jpg'
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function call(path: string, body: unknown, db: LocalD1) {
  return fetchWithAccount(productsRoutes, new Request('http://localhost' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }), { DB: db })
}

/** products.shop_id 是外键，造商品前先有店铺 */
async function seedShop(db: LocalD1): Promise<void> {
  await db.prepare("INSERT INTO shops (id, name) VALUES ('shop-1', 'Shop 1')").run()
}

describe.each([
  ['按图片地址（相册页，商品不一定入库）', { images: [IMG_A, IMG_B] }],
  ['按本地商品 id（商品管理页）', { product_ids: ['local-a', 'local-b'] }],
])('POST /products/refresh — %s', (_label, payload) => {
  let db: LocalD1
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    db = await createInMemoryD1()
    await seedShop(db)
    await db.prepare("INSERT INTO products (id, shop_id, name, sku, image_url) VALUES (?, 'shop-1', 'A', 'code-a', ?)").bind('local-a', IMG_A).run()
    await db.prepare("INSERT INTO products (id, shop_id, name, sku, image_url) VALUES (?, 'shop-1', 'B', 'code-b', ?)").bind('local-b', IMG_B).run()
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('把图片地址里的源站商品 id 交给置顶接口', async () => {
    fetchMock.mockResolvedValue(json({ success: true }))

    const res = await call('/refresh', payload, db)

    expect(res.status).toBe(200)
    const body = await res.json() as { success: boolean; count: number }
    expect(body).toMatchObject({ success: true, count: 2 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(STICK_URL)
    expect(JSON.parse(init.body as string)).toEqual([
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    ])
  })

  it('源站拒绝时把它的提示原样返回，不报成功', async () => {
    fetchMock.mockResolvedValue(json({ success: false, msg: '今日刷新次数已达上限' }))

    const res = await call('/refresh', payload, db)

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: '今日刷新次数已达上限' })
  })

  it('源站失败但没给原因时使用默认提示', async () => {
    fetchMock.mockResolvedValue(json({ success: false }))

    const res = await call('/refresh', payload, db)

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: '源站刷新失败，未返回原因' })
  })

  it('源站返回 HTML 时报错带上接口与状态码，不报成功', async () => {
    fetchMock.mockResolvedValue(new Response('<!doctype html><html>busy</html>', { status: 502, headers: { 'Content-Type': 'text/html' } }))

    const res = await call('/refresh', payload, db)

    expect(res.status).toBe(502)
    const body = await res.json() as { error: string }
    expect(body.error).toBe('调用第三方接口失败: 源站置顶接口返回非 JSON（HTTP 502）：<!doctype html><html>busy</html>')
  })

  it('源站网关错误页（非 2xx + HTML）时带上状态码与正文片段', async () => {
    fetchMock.mockResolvedValue(new Response('<html><body>504 Gateway Time-out</body></html>', { status: 504, headers: { 'Content-Type': 'text/html' } }))

    const res = await call('/refresh', payload, db)

    expect(res.status).toBe(502)
    const body = await res.json() as { error: string }
    expect(body.error).toBe('调用第三方接口失败: 源站置顶接口返回非 JSON（HTTP 504）：<html><body>504 Gateway Time-out</body></html>')
  })

  it('源站返回非 2xx 但正文是 JSON 时，仍按它的业务结果处理', async () => {
    fetchMock.mockResolvedValue(json({ success: false, msg: '登录已失效' }, 401))

    const res = await call('/refresh', payload, db)

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: '登录已失效' })
  })

  it('本系统不再做每日刷新数量限制：已刷新 100 次后仍会请求源站', async () => {
    await db.prepare("UPDATE products SET refreshed_at = '2026-12-25T00:00:00.000Z'").run()
    fetchMock.mockResolvedValue(json({ success: true, msg: null }))

    const res = await call('/refresh', payload, db)

    expect(res.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('POST /products/refresh — 入参校验', () => {
  let db: LocalD1

  beforeEach(async () => {
    db = await createInMemoryD1()
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it.each([
    ['什么都不传', {}],
    ['传空数组', { images: [] }],
    ['数组里混有非字符串', { images: [IMG_A, 42] }],
  ])('%s 时返回 400 且不请求源站', async (_label, payload) => {
    const res = await call('/refresh', payload, db)

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: '请选择商品' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('图片地址里取不出源站商品 id 时返回 400', async () => {
    const res = await call('/refresh', { images: ['0.jpg'] }, db)

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: '未找到可刷新的商品（缺少图片URL）' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('按本地 id 刷新时跳过没有图片地址的商品，只刷新有图的', async () => {
    await seedShop(db)
    await db.prepare("INSERT INTO products (id, shop_id, name, sku, image_url) VALUES ('no-img', 'shop-1', 'N', 'code-n', '')").run()
    await db.prepare("INSERT INTO products (id, shop_id, name, sku, image_url) VALUES ('local-a', 'shop-1', 'A', 'code-a', ?)").bind(IMG_A).run()
    vi.mocked(fetch).mockResolvedValue(json({ success: true }))

    const res = await call('/refresh', { product_ids: ['no-img', 'local-a'] }, db)

    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ success: true, count: 1 })
  })

  it('按本地 id 刷新时不串账号：别的账号的商品不会被刷新', async () => {
    await seedShop(db)
    await db.prepare("INSERT INTO products (id, account_id, shop_id, name, sku, image_url) VALUES ('theirs', 'other-account', 'shop-1', 'T', 'code-t', ?)").bind(IMG_A).run()

    const res = await call('/refresh', { product_ids: ['theirs'] }, db)

    expect(res.status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('POST /products/refresh — refreshed_at 的写入范围', () => {
  let db: LocalD1
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    db = await createInMemoryD1()
    await seedShop(db)
    await db.prepare("INSERT INTO products (id, shop_id, name, sku, image_url) VALUES ('local-a', 'shop-1', 'A', 'code-a', ?)").bind(IMG_A).run()
    fetchMock = vi.fn().mockResolvedValue(json({ success: true }))
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('按本地 id 刷新成功后，整条请求只写入这些商品的 refreshed_at', async () => {
    const writes: string[] = []
    const prepare = vi.spyOn(db, 'prepare')
    await call('/refresh', { product_ids: ['local-a'] }, db)
    for (const [sql] of prepare.mock.calls) {
      if (!/^\s*SELECT/i.test(sql)) writes.push(sql)
    }

    expect(writes).toHaveLength(1)
    expect(writes[0]).toMatch(/^UPDATE products SET refreshed_at = \? WHERE id IN \(\?\) AND account_id = \?$/)
    const saved = await db.prepare('SELECT refreshed_at FROM products WHERE id = ?').bind('local-a').first<{ refreshed_at: string | null }>()
    expect(saved?.refreshed_at).not.toBeNull()
  })

  it('按图片地址刷新时不写库：未入库的商品不为此建行', async () => {
    const prepare = vi.spyOn(db, 'prepare')

    const res = await call('/refresh', { images: [IMG_B] }, db)

    expect(res.status).toBe(200)
    expect(prepare.mock.calls.map(([sql]) => sql).every((sql) => /^\s*SELECT/i.test(sql))).toBe(true)
    const count = await db.prepare('SELECT COUNT(*) as cnt FROM products').first<{ cnt: number }>()
    expect(count?.cnt).toBe(1)
  })

  it('源站拒绝时不写 refreshed_at', async () => {
    fetchMock.mockResolvedValue(json({ success: false, msg: '今日刷新次数已达上限' }))

    await call('/refresh', { product_ids: ['local-a'] }, db)

    const saved = await db.prepare('SELECT refreshed_at FROM products WHERE id = ?').bind('local-a').first<{ refreshed_at: string }>()
    expect(saved?.refreshed_at).toBe('')
  })
})

describe.each([
  ['按商品 code（相册页，商品不一定入库）', '/price', { code: '1260856249', price: 888 }],
  ['按本地商品 id（商品管理页）', '/local-1/price', { price: 888 }],
])('POST %s — 改源站价格', (_label, path, payload) => {
  let db: LocalD1
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    db = await createInMemoryD1()
    await seedShop(db)
    await db.prepare("INSERT INTO products (id, shop_id, name, sku, price) VALUES ('local-1', 'shop-1', 'A', '1260856249', '100')").run()
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('先按 code 点查源站商品，再整组回传新价', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === DETAIL_URL) return json({ success: true, data: { id: 'pid-1', gVos: [{ specName: '红', specGoodsPrice: 100, specGoodsStorage: 5 }] } })
      if (url === UPDATE_PRICE_URL) return json({ success: true })
      throw new Error('unexpected ' + url)
    })

    const res = await call(path, payload, db)

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ price: 888 })
    const [detailUrl, detailInit] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(detailUrl).toBe(DETAIL_URL)
    expect(JSON.parse(detailInit.body as string)).toEqual({ code: '1260856249' })
    const [updateUrl, updateInit] = fetchMock.mock.calls[1] as [string, RequestInit]
    expect(updateUrl).toBe(UPDATE_PRICE_URL)
    // 多规格保形：只改价，其余规格字段原样带回
    expect(JSON.parse(updateInit.body as string)).toEqual({
      id: 'pid-1',
      code: '1260856249',
      price: 888,
      gVos: [{ specName: '红', specGoodsPrice: 888, specGoodsStorage: 5 }],
    })
  })

  it('源站没有规格时用默认规格兜底', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === DETAIL_URL) return json({ success: true, data: { id: 'pid-1', gVos: null } })
      if (url === UPDATE_PRICE_URL) return json({ success: true })
      throw new Error('unexpected ' + url)
    })

    const res = await call(path, payload, db)

    expect(res.status).toBe(200)
    const [, updateInit] = fetchMock.mock.calls[1] as [string, RequestInit]
    expect(JSON.parse(updateInit.body as string)).toMatchObject({
      gVos: [{ specName: '默认规格', specGoodsPrice: 888 }],
    })
  })

  it('只改源站价格，本地库的价格快照不动', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === DETAIL_URL) return json({ success: true, data: { id: 'pid-1', gVos: null } })
      if (url === UPDATE_PRICE_URL) return json({ success: true })
      throw new Error('unexpected ' + url)
    })

    const prepare = vi.spyOn(db, 'prepare')
    await call(path, payload, db)

    expect(prepare.mock.calls.map(([sql]) => sql).every((sql) => /^\s*SELECT/i.test(sql))).toBe(true)
    const saved = await db.prepare('SELECT price FROM products WHERE id = ?').bind('local-1').first<{ price: string }>()
    expect(saved?.price).toBe('100')
  })

  it('源站改价失败时透传它的提示', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === DETAIL_URL) return json({ success: true, data: { id: 'pid-1', gVos: null } })
      if (url === UPDATE_PRICE_URL) return json({ success: false, msg: '商品已下架，无法改价' })
      throw new Error('unexpected ' + url)
    })

    const res = await call(path, payload, db)

    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: '商品已下架，无法改价' })
  })

  it.each([0, -5, Number.NaN, Number.POSITIVE_INFINITY, '888', null, undefined])('价格不是正数（%s）时返回 400 且不请求源站', async (price) => {
    const res = await call(path, { ...payload, price }, db)

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: '价格必须是正数' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('POST /products/price — 入参校验', () => {
  let db: LocalD1

  beforeEach(async () => {
    db = await createInMemoryD1()
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it.each([
    ['缺少 code', { price: 888 }],
    ['code 为空字符串', { code: '', price: 888 }],
    ['code 不是字符串', { code: 1260856249, price: 888 }],
  ])('%s 时返回 400 且不请求源站', async (_label, payload) => {
    const res = await call('/price', payload, db)

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: '缺少商品编码' })
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('POST /products/:id/price — 按本地 id 改价', () => {
  let db: LocalD1

  beforeEach(async () => {
    db = await createInMemoryD1()
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('商品不存在返回 404', async () => {
    const res = await call('/no-such/price', { price: 888 }, db)

    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: '商品不存在' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('不串账号：别的账号的商品视为不存在', async () => {
    await seedShop(db)
    await db.prepare("INSERT INTO products (id, account_id, shop_id, name, sku) VALUES ('theirs', 'other-account', 'shop-1', 'T', 'code-t')").run()

    const res = await call('/theirs/price', { price: 888 }, db)

    expect(res.status).toBe(404)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('商品没有源站编码时返回 400', async () => {
    await seedShop(db)
    await db.prepare("INSERT INTO products (id, shop_id, name, sku) VALUES ('no-sku', 'shop-1', 'N', '')").run()

    const res = await call('/no-sku/price', { price: 888 }, db)

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: '该商品没有源站编码，无法改价' })
    expect(fetch).not.toHaveBeenCalled()
  })
})
