import { Hono } from 'hono'
import { getPriceWithFallback } from '../utils/price'
import { buildYxcappHeaders } from '../utils/yxcapp'
import { getAliyizhanCredentials, getYxcappCredentials } from '../utils/credentials'
import type { RouteEnv } from '../utils/account'
import type { DailyProduct, DailyProductsResult, PriceCompareItem, PriceCompareResult } from '@statistic/shared'

const products = new Hono<RouteEnv>()

// --- 当日刷新商品列表（上游按 label / 关键词 / 日期查询）---
const DAILY_PRODUCTS_API = 'https://yxcapp.cn/personProduct/getPersonProductByLabelAndKeyword.action'

interface ExternalDailyProductRow {
  id: string
  code: string
  title: string | null
  description: string | null
  price: number | null
  shopCode: string | null
  createdTime: number | null
  pics: { picList: string[] } | null
}

interface ExternalDailyProductsResponse {
  success: boolean
  msg?: string | null
  data?: {
    info?: { day_upload?: string; mouth_upload?: string } | null
    rows?: ExternalDailyProductRow[] | null
  } | null
}

products.post('/daily', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const body = await c.req.json<{
    label_id?: string
    keyword?: string
    date?: string
    page?: number
    page_size?: number
    shop_id?: string
  }>()
  const labelId = body.label_id?.trim() || ''
  const keyword = body.keyword?.trim() || ''
  const date = body.date?.trim() || ''
  const page = Math.max(1, body.page || 1)
  const pageSize = Math.min(100, Math.max(1, body.page_size || 30))
  const requestedShopId = body.shop_id?.trim() || ''

  const shop = requestedShopId
    ? await db.prepare('SELECT id FROM shops WHERE id = ? AND account_id = ?').bind(requestedShopId, accountId).first<{ id: string }>()
    : await db.prepare('SELECT id FROM shops WHERE account_id = ? ORDER BY created_at LIMIT 1').bind(accountId).first<{ id: string }>()
  if (!shop) {
    return c.json({ error: '请先创建店铺' }, 400)
  }

  const labelExists = labelId
    ? await db.prepare('SELECT label_id FROM product_labels WHERE account_id = ? AND label_id = ?').bind(accountId, labelId).first()
    : null

  const creds = await getYxcappCredentials(db, accountId)
  if (!creds.holder || !creds.cookie) {
    return c.json({ error: '请先在凭证设置中配置 yxcapp 凭证' }, 400)
  }

  let json: ExternalDailyProductsResponse
  try {
    const resp = await fetch(DAILY_PRODUCTS_API, {
      method: 'POST',
      headers: buildYxcappHeaders(creds.cookie),
      body: JSON.stringify({
        pageSize,
        uid: '',
        labelId: labelId ? [labelId] : [],
        endTime: date,
        holder: creds.holder,
        code: '',
        keyword,
        type: 0,
        startTime: date,
        pageIndex: page - 1,
        state: '',
        noDisplay: '',
        sortType: '',
        orderBy: 1,
      }),
      signal: AbortSignal.timeout(15000),
    })
    json = await resp.json<ExternalDailyProductsResponse>()
  } catch {
    return c.json({ error: '上游商品接口请求失败' }, 502)
  }

  if (!json?.success) {
    return c.json({ error: json?.msg || '上游商品接口返回错误' }, 502)
  }

  const rows = json.data?.rows || []
  const items: DailyProduct[] = rows.map((row) => {
    const imageUrls = row.pics?.picList || []
    return {
      id: row.id,
      product_id: '',
      shop_id: '',
      code: row.code,
      title: row.title || '',
      description: row.description || '',
      price: typeof row.price === 'number' ? row.price : null,
      imageUrl: imageUrls[0] || '',
      imageUrls,
      shopCode: row.shopCode || '',
      createdTime: typeof row.createdTime === 'number' ? row.createdTime : null,
    }
  })

  // 入库：按 shop_id + sku 去重 upsert；选了标签时同时建立商品-标签关联
  let imported = 0
  for (const item of items) {
    if (!item.code) continue
    const name = item.title || item.description || item.code
    const price = item.price === null ? '' : String(item.price)
    await db.prepare(
      `INSERT INTO products (id, account_id, shop_id, name, image_url, description, sku, price)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(shop_id, sku) DO UPDATE SET
         name = excluded.name,
         image_url = excluded.image_url,
         description = excluded.description,
         price = excluded.price,
         updated_at = datetime('now')`
    ).bind(crypto.randomUUID(), accountId, shop.id, name, item.imageUrl, item.description, item.code, price).run()
    imported++

    const product = await db.prepare('SELECT id FROM products WHERE account_id = ? AND shop_id = ? AND sku = ?')
      .bind(accountId, shop.id, item.code).first<{ id: string }>()
    item.product_id = product?.id || ''
    item.shop_id = shop.id

    if (labelExists && product) {
      await db.prepare(
        'INSERT OR IGNORE INTO product_label_relations (id, account_id, product_id, label_id) VALUES (?, ?, ?, ?)'
      ).bind(crypto.randomUUID(), accountId, product.id, labelId).run()
    }
  }

  const result: DailyProductsResult = {
    items,
    page,
    page_size: pageSize,
    has_more: rows.length === pageSize,
    imported,
    shop_id: shop.id,
    info: {
      day_upload: json.data?.info?.day_upload || '0',
      mouth_upload: json.data?.info?.mouth_upload || '0',
    },
  }
  return c.json(result)
})

products.get('/', async (c) => {
  const shopId = c.req.query('shop_id')
  const dateFilter = c.req.query('date')
  const search = c.req.query('search')
  const sortBy = c.req.query('sort_by') || 'created_at'
  const sortOrder = c.req.query('sort_order') || 'desc'
  const page = Math.max(1, parseInt(c.req.query('page') || '1'))
  const pageSize = Math.max(1, parseInt(c.req.query('page_size') || '30'))
  const offset = (page - 1) * pageSize
  const labelId = c.req.query('label_id')
  const db = c.env.DB
  const accountId = c.get('accountId')

  const statsDate = dateFilter || new Date(Date.now() - 86400000).toISOString().slice(0, 10)

  const conditions: string[] = ['p.account_id = ?']
  const countParams: string[] = [accountId]

  if (shopId) {
    conditions.push('p.shop_id = ?')
    countParams.push(shopId)
  }
  if (dateFilter) {
    conditions.push('p.id IN (SELECT product_id FROM product_visitor_relations WHERE date = ? AND account_id = ?)')
    countParams.push(dateFilter, accountId)
  }
  if (search) {
    conditions.push('p.description LIKE ?')
    countParams.push(`%${search}%`)
  }
  if (labelId) {
    conditions.push('p.id IN (SELECT product_id FROM product_label_relations WHERE label_id = ? AND account_id = ?)')
    countParams.push(labelId, accountId)
  }
  if (c.req.query('no_label') === '1') {
    conditions.push("p.id NOT IN (SELECT product_id FROM product_label_relations WHERE label_id != '__NONE__' AND account_id = ?)")
    countParams.push(accountId)
  }

  const where = ` WHERE ${conditions.join(' AND ')}`

  const countResult = await db.prepare(`SELECT COUNT(*) as total FROM products p${where}`).bind(...countParams).first()
  const total = (countResult?.total as number) || 0

  // 排序字段映射
  const sortColumnMap: Record<string, string> = {
    created_at: 'p.created_at',
    visitors: 'yesterday_visitors',
    transactions: 'transaction_count',
  }
  const sortColumn = sortColumnMap[sortBy] || 'p.created_at'
  const orderClause = sortOrder === 'asc' ? 'ASC' : 'DESC'

  const dataParams = [statsDate, ...countParams]
  const query = `SELECT p.*, s.name as shop_name, COALESCE(ps.viewer_count, 0) as yesterday_visitors,
    COALESCE(SUM(t.quantity), 0) as transaction_count,
    (SELECT pn.content FROM product_notes pn WHERE pn.product_id = p.id AND pn.account_id = p.account_id ORDER BY pn.created_at DESC LIMIT 1) as latest_note_content,
    (SELECT pn.created_at FROM product_notes pn WHERE pn.product_id = p.id AND pn.account_id = p.account_id ORDER BY pn.created_at DESC LIMIT 1) as latest_note_at
    FROM products p
    JOIN shops s ON p.shop_id = s.id AND s.account_id = p.account_id
    LEFT JOIN daily_product_stats ps ON ps.product_id = p.id AND ps.date = ? AND ps.account_id = p.account_id
    LEFT JOIN transactions t ON t.product_id = p.id AND t.account_id = p.account_id
    ${where}
    GROUP BY p.id
    ORDER BY ${sortColumn} ${orderClause}
    LIMIT ? OFFSET ?`
  const result = await db.prepare(query).bind(...dataParams, pageSize, offset).all()

  return c.json({ items: result.results, total, page, page_size: pageSize })
})

products.post('/', async (c) => {
  const { shop_id, name, image_url, description, sku, price } = await c.req.json()
  const db = c.env.DB
  const accountId = c.get('accountId')
  const shop = await db.prepare('SELECT id FROM shops WHERE id = ? AND account_id = ?').bind(shop_id, accountId).first()
  if (!shop) {
    return c.json({ error: '店铺不存在' }, 400)
  }
  const aliCreds = await getAliyizhanCredentials(db, accountId)
  const finalPrice = await getPriceWithFallback(description || '', price, sku, aliCreds)
  // 检查是否已存在相同 shop_id + sku 的商品
  const existing = await db.prepare('SELECT id FROM products WHERE account_id = ? AND shop_id = ? AND sku = ?')
    .bind(accountId, shop_id, sku || '').first<{ id: string }>()
  if (existing) {
    // 已存在则更新并返回已有 ID
    await db.prepare('UPDATE products SET name = ?, image_url = ?, description = ?, price = ?, updated_at = datetime("now") WHERE id = ? AND account_id = ?')
      .bind(name, image_url || '', description || '', finalPrice, existing.id, accountId).run()
    return c.json({ id: existing.id, shop_id, name, image_url, description, sku, price: finalPrice })
  }
  const id = crypto.randomUUID()
  await db.prepare('INSERT INTO products (id, account_id, shop_id, name, image_url, description, sku, price) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, accountId, shop_id, name, image_url || '', description || '', sku || '', finalPrice).run()
  return c.json({ id, shop_id, name, image_url, description, sku, price: finalPrice })
})

products.put('/:id', async (c) => {
  const { name, image_url, description, sku, price } = await c.req.json()
  const db = c.env.DB
  const accountId = c.get('accountId')
  const aliCreds = await getAliyizhanCredentials(db, accountId)
  const finalPrice = await getPriceWithFallback(description || '', price, sku, aliCreds)
  await db.prepare('UPDATE products SET name = ?, image_url = ?, description = ?, sku = ?, price = ?, updated_at = datetime("now") WHERE id = ? AND account_id = ?')
    .bind(name, image_url || '', description || '', sku || '', finalPrice, c.req.param('id'), accountId).run()
  return c.json({ message: '更新成功' })
})

products.delete('/:id', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  await db.prepare('DELETE FROM products WHERE id = ? AND account_id = ?').bind(c.req.param('id'), accountId).run()
  return c.json({ message: '删除成功' })
})

// --- Refresh products via third-party API ---
products.post('/refresh', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const { product_ids } = await c.req.json<{ product_ids: string[] }>()

  if (!product_ids?.length) {
    return c.json({ error: '请选择商品' }, 400)
  }

  // 每日刷新数不超过100
  const today = new Date().toISOString().slice(0, 10)
  const todayRefreshed = await db.prepare(
    `SELECT COUNT(*) as cnt FROM products WHERE refreshed_at >= ? AND refreshed_at < ? AND account_id = ?`
  ).bind(today, today + 'T23:59:59', accountId).first<{ cnt: number }>()
  if ((todayRefreshed?.cnt || 0) + product_ids.length > 100) {
    return c.json({ error: `每日刷新数量已达上限（今日已刷新 ${todayRefreshed?.cnt || 0} 个，上限 100）` }, 400)
  }

  // 查询商品的 image_url
  const placeholders = product_ids.map(() => '?').join(',')
  const productsData = await db.prepare(
    `SELECT id, image_url FROM products WHERE id IN (${placeholders}) AND account_id = ?`
  ).bind(...product_ids, accountId).all()

  // 从 image_url 提取 id：倒数第二个路径段
  const extractId = (url: string): string | null => {
    if (!url) return null
    const parts = url.split('/')
    // parts: ['http:', '', 'domain', 'person', '{id}', '{num}.jpg']
    // 倒数第一个斜杠到倒数第三个斜杠中间 = 倒数第二个路径段
    return parts.length >= 2 ? parts[parts.length - 2] : null
  }

  const ids: string[] = []
  for (const p of productsData.results as { id: string; image_url: string }[]) {
    const extracted = extractId(p.image_url)
    if (extracted) ids.push(extracted)
  }

  if (ids.length === 0) {
    return c.json({ error: '未找到可刷新的商品（缺少图片URL）' }, 400)
  }

  // 调用第三方接口
  const creds = await getYxcappCredentials(db, accountId)
  if (!creds.cookie) {
    return c.json({ error: '请先在凭证设置中配置 yxcapp 凭证' }, 400)
  }
  try {
    const resp = await fetch('https://yxcapp.cn/personProduct/V3/stickArrayPersonProduct.action', {
      method: 'POST',
      headers: buildYxcappHeaders(creds.cookie),
      body: JSON.stringify(ids),
    })

    if (!resp.ok) {
      return c.json({ error: `第三方接口返回错误: ${resp.status}` }, 502)
    }
  } catch (err: any) {
    return c.json({ error: `调用第三方接口失败: ${err.message}` }, 502)
  }

  // 更新 refreshed_at
  const now = new Date().toISOString()
  for (const p of productsData.results as { id: string }[]) {
    await db.prepare('UPDATE products SET refreshed_at = ? WHERE id = ? AND account_id = ?').bind(now, p.id, accountId).run()
  }

  return c.json({ success: true, count: ids.length, refreshed_at: now })
})

// --- 商品备注（一个商品可有多条）---
products.get('/:id/notes', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const result = await db.prepare(
    `SELECT id, product_id, content, created_at FROM product_notes WHERE product_id = ? AND account_id = ? ORDER BY created_at DESC`
  ).bind(c.req.param('id'), accountId).all()
  return c.json(result.results)
})

products.post('/:id/notes', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const productId = c.req.param('id')
  const { content } = await c.req.json<{ content: string }>()
  if (!content || !content.trim()) {
    return c.json({ error: '备注内容不能为空' }, 400)
  }
  const product = await db.prepare('SELECT id FROM products WHERE id = ? AND account_id = ?').bind(productId, accountId).first()
  if (!product) {
    return c.json({ error: '商品不存在' }, 404)
  }
  const id = crypto.randomUUID()
  await db.prepare(
    'INSERT INTO product_notes (id, account_id, product_id, content) VALUES (?, ?, ?, ?)'
  ).bind(id, accountId, productId, content.trim()).run()
  const row = await db.prepare(
    'SELECT id, product_id, content, created_at FROM product_notes WHERE id = ? AND account_id = ?'
  ).bind(id, accountId).first()
  return c.json(row)
})

products.delete('/:id/notes/:noteId', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  await db.prepare('DELETE FROM product_notes WHERE id = ? AND product_id = ? AND account_id = ?')
    .bind(c.req.param('noteId'), c.req.param('id'), accountId).run()
  return c.json({ message: '删除成功' })
})

// --- 比价（以图搜图）：下载商品封面图，调 gxhy 接口搜同款报价 ---
// 接口调研见 docs/research/2026-11-23-gxhy1688-image-search-api.md：
// multipart 传 file + index，无鉴权；浏览器直连会被 CORS 拦（白名单制），只能服务端代理
const GXHY_IMG_SEARCH_URL = 'https://api.gxhy1688.com/personProduct/getImgSearchResultV2.action'

/** gxhy 以图搜图原始响应（仅取用到的字段） */
interface GxhyImgSearchResponse {
  success?: boolean
  msg?: string
  data: { sortList: GxhySortItem[] | null } | null
}

interface GxhySortItem {
  /** 商品 uuid（2026-12-17 实测整页 97/97 唯一；pid 同页可重复，勿用作 key） */
  id: string | null
  /** 10 位数字商品编码，同为整页唯一，id 缺失时兜底 */
  code: string | null
  /** 店铺 uid——图搜结果里唯一有值的店铺标识（uid 字段恒为 null），与 address 一一对应 */
  holder: string | null
  /** 商家手填短标题（≤29 字符，常为描述截断/改写版，价格可能被改） */
  title: string | null
  /** 完整商品描述 */
  description: string | null
  address: string | null
  price: number | null
  pics: { picList: string[] } | null
  /** 商品上架时间（毫秒时间戳） */
  createdTime: number | null
}

/** 下载封面并调 gxhy 以图搜图（两个比价端点共用），失败抛 Error(给用户的错误文案) */
async function gxhySearchByImage(imageUrl: string): Promise<PriceCompareItem[]> {
  // 下载封面图（8s 超时）
  let imageBytes: ArrayBuffer
  try {
    const imgResp = await fetch(imageUrl, { signal: AbortSignal.timeout(8000) })
    if (!imgResp.ok) throw new Error('封面图下载失败')
    imageBytes = await imgResp.arrayBuffer()
  } catch {
    throw new Error('封面图下载失败')
  }

  // 调 gxhu 以图搜图（15s 超时），只取第一页（index=0，约 96 条）
  const form = new FormData()
  form.append('file', new File([imageBytes], 'cover.jpg', { type: 'image/jpeg' }))
  form.append('index', '0')
  let body: GxhyImgSearchResponse
  try {
    const resp = await fetch(GXHY_IMG_SEARCH_URL, { method: 'POST', body: form, signal: AbortSignal.timeout(15000) })
    body = await resp.json<GxhyImgSearchResponse>()
  } catch {
    throw new Error('比价服务暂不可用')
  }
  if (body.success === false || !body.data) {
    throw new Error(body.msg || '比价服务暂不可用')
  }
  // 保持接口返回顺序展示（不排序）；展示描述而非 gxhy 的短 title（title 是
  // 商家单独维护的 ≤29 字符引流标题，与真实描述有出入，价格都可能被改）
  return (body.data.sortList || []).map((s): PriceCompareItem => ({
    id: s.id || s.code || '',
    description: s.description || s.title || '',
    merchant: s.address || '',
    merchantUid: s.holder || '',
    price: typeof s.price === 'number' ? s.price : null,
    imageUrl: (s.pics && s.pics.picList[0]) || '',
    createdTime: typeof s.createdTime === 'number' ? s.createdTime : null,
  }))
}

products.post('/:id/price-compare', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const product = await db.prepare('SELECT image_url, price FROM products WHERE id = ? AND account_id = ?')
    .bind(c.req.param('id'), accountId).first<{ image_url: string | null; price: string | null }>()
  if (!product || !product.image_url) {
    return c.json({ error: '该商品没有封面图，无法比价' }, 400)
  }
  const myPrice = Number.parseFloat(product.price || '')

  try {
    const items = await gxhySearchByImage(product.image_url)
    return c.json({ items, myPrice: Number.isFinite(myPrice) ? myPrice : null } satisfies PriceCompareResult)
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '比价服务暂不可用' }, 502)
  }
})

// 按图直比：搬运页源站商品（未入库、无 D1 id）用，图址与现价由调用方直传
products.post('/price-compare', async (c) => {
  const body = await c.req.json<{ image_url?: unknown; price?: unknown }>()
    .catch((): { image_url?: unknown; price?: unknown } => ({}))
  const imageUrl = body.image_url
  if (typeof imageUrl !== 'string' || imageUrl === '') {
    return c.json({ error: '缺少封面图地址，无法比价' }, 400)
  }
  const myPrice = typeof body.price === 'number' && Number.isFinite(body.price) ? body.price : null

  try {
    const items = await gxhySearchByImage(imageUrl)
    return c.json({ items, myPrice } satisfies PriceCompareResult)
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '比价服务暂不可用' }, 502)
  }
})

// --- 改价（比价后直接改源站价格）---
// 契约见 docs/research/2026-12-16-yxcapp-product-edit-api.md：
// updateByAlbum 最小 payload 即可改价（描述/图片/上架状态保留）；
// 多规格商品整组回传、每条规格只改 specGoodsPrice（与网站编辑页行为一致）
const YXC_PRODUCT_API = 'https://yxcapp.cn/personProduct/getPersonProduct.action?marketCode=gz'
const YXC_UPDATE_PRICE_API = 'https://yxcapp.cn/personProduct/updateByAlbum.action?marketCode=gz'

/** 改价链路两跳共用的明文 JSON 信封（仅声明用到的字段） */
interface YxcPriceEnvelope {
  success: boolean
  msg?: string | null
  data?: { id: string; gVos?: Record<string, unknown>[] | null } | null
}

products.post('/:id/price', async (c) => {
  const db = c.env.DB
  const body = await c.req.json<{ price?: unknown }>().catch((): { price?: unknown } => ({}))
  const price = body.price

  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
    return c.json({ error: '价格必须是正数' }, 400)
  }

  const product = await db.prepare('SELECT sku FROM products WHERE id = ? AND account_id = ?')
    .bind(c.req.param('id'), c.get('accountId')).first<{ sku: string }>()
  if (!product) return c.json({ error: '商品不存在' }, 404)
  if (!product.sku) return c.json({ error: '该商品没有源站编码，无法改价' }, 400)

  const creds = await getYxcappCredentials(db, c.get('accountId'))
  if (!creds.cookie) {
    return c.json({ error: '请先在凭证设置中配置 yxcapp 凭证' }, 400)
  }
  const headers = buildYxcappHeaders(creds.cookie)

  try {
    // 第一跳：按 sku 点查源站商品，拿 pid 与原规格（多规格保形）
    const detailResp = await fetch(YXC_PRODUCT_API, {
      method: 'POST',
      headers,
      body: JSON.stringify({ code: product.sku }),
    })
    const detail = await detailResp.json<YxcPriceEnvelope>()
    if (!detail.success || !detail.data) {
      return c.json({ error: detail.msg || '源站商品查询失败' }, 502)
    }

    // 第二跳：整组回传，每条规格只改价；无规格时用默认规格兜底
    const gVos = detail.data.gVos?.length
      ? detail.data.gVos.map((spec) => ({ ...spec, specGoodsPrice: price }))
      : [{ specName: '默认规格', specGoodsPrice: price, specGoodsStorage: 99 }]
    const updateResp = await fetch(YXC_UPDATE_PRICE_API, {
      method: 'POST',
      headers,
      body: JSON.stringify({ id: detail.data.id, code: product.sku, price, gVos }),
    })
    const update = await updateResp.json<YxcPriceEnvelope>()
    if (!update.success) {
      return c.json({ error: update.msg || '源站改价失败' }, 502)
    }
  } catch {
    return c.json({ error: '源站接口请求失败' }, 502)
  }

  // 源站已生效，本地镜像同步
  await db.prepare("UPDATE products SET price = ?, updated_at = datetime('now') WHERE id = ? AND account_id = ?")
    .bind(String(price), c.req.param('id'), c.get('accountId')).run()
  return c.json({ price })
})

export default products
