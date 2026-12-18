import { Hono } from 'hono'
import type { ExternalData, ExternalVisitor, ExternalCustomerVisitor, ExternalVisitorRecord, LabelProductStat, LabelSalesItem, LabelSalesProduct, LabelTrendItem, LabelTxTrendItem } from '@statistic/shared'
import { extractPrice, extractPriceWithApi } from '../utils/price'
import { syncProductLabel } from '../utils/label'
import { getAliyizhanCredentials, getYxcappCredentials } from '../utils/credentials'
import type { RouteEnv } from '../utils/account'

const stats = new Hono<RouteEnv>()

// --- Import plaintext JSON ---
stats.post('/import', async (c) => {
  const { data, shop_id, date } = await c.req.json<{
    data: ExternalData
    shop_id: string
    date: string
  }>()

  if (!shop_id || !date) {
    return c.json({ error: '请选择店铺和日期' }, 400)
  }

  if (!data?.success || !data?.data?.vroList?.length) {
    return c.json({ error: '数据格式异常：success 不为 true 或 vroList 为空' }, 400)
  }

  const parsed = data

  const db = c.env.DB
  const accountId = c.get('accountId')

  const shop = await db.prepare('SELECT id FROM shops WHERE id = ? AND account_id = ?').bind(shop_id, accountId).first()
  if (!shop) {
    return c.json({ error: '店铺不存在' }, 400)
  }

  const totalVisitors = parsed.data.vroList.reduce((sum, item) => sum + (item.productVisitorNum || 0), 0)
  const yxcCreds = await getYxcappCredentials(db, accountId)

  // Upsert shop stats
  await db.prepare(
    'INSERT INTO daily_shop_stats (id, account_id, shop_id, date, visitor_count) VALUES (?, ?, ?, ?, ?) ON CONFLICT(shop_id, date) DO UPDATE SET visitor_count = ?'
  ).bind(crypto.randomUUID(), accountId, shop_id, date, totalVisitors, totalVisitors).run()

  // Upsert each product
  for (const item of parsed.data.vroList) {
    const price = extractPrice(item.description || '')
    await db.prepare(
      `INSERT INTO products (id, account_id, shop_id, name, image_url, description, sku, price) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(shop_id, sku) DO UPDATE SET image_url = COALESCE(?, image_url), description = COALESCE(?, description), price = COALESCE(?, price), updated_at = datetime("now")`
    ).bind(crypto.randomUUID(), accountId, shop_id, item.code, item.picUrl || '', item.description || '', item.code, price, item.picUrl || null, item.description || null, price || null).run()

    const product = await db.prepare('SELECT id FROM products WHERE account_id = ? AND shop_id = ? AND sku = ?').bind(accountId, shop_id, item.code).first()

    await db.prepare(
      'INSERT INTO daily_product_stats (id, account_id, product_id, shop_id, date, view_count, viewer_count) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(product_id, date) DO UPDATE SET view_count = ?, viewer_count = ?'
    ).bind(crypto.randomUUID(), accountId, product!.id, shop_id, date, item.productVisitorNum || 0, item.productVisitorNum || 0, item.productVisitorNum || 0, item.productVisitorNum || 0).run()

    // 同步商品 label
    await syncProductLabel(db, accountId, (product as { id: string }).id, item.code, yxcCreds).catch(() => {})
  }

  return c.json({ message: '数据导入成功', imported_products: parsed.data.vroList.length, total_visitors: totalVisitors })
})

// --- Dashboard ---
stats.get('/dashboard', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const shopId = c.req.query('shop_id')

  const today = new Date().toISOString().slice(0, 10)
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10)

  let shopFilter = ''
  const params: string[] = []
  if (shopId) {
    shopFilter = ' AND shop_id = ?'
    params.push(shopId)
  }

  const [todayStats, yesterdayStats] = await Promise.all([
    db.prepare(`SELECT COALESCE(SUM(visitor_count), 0) as total FROM daily_shop_stats WHERE date = ? AND account_id = ?${shopFilter}`).bind(today, accountId, ...params).first(),
    db.prepare(`SELECT COALESCE(SUM(visitor_count), 0) as total FROM daily_shop_stats WHERE date = ? AND account_id = ?${shopFilter}`).bind(yesterday, accountId, ...params).first(),
  ])

  const sevenDaysAgo = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10)
  const trendParams = shopId ? [sevenDaysAgo, accountId, shopId] : [sevenDaysAgo, accountId]
  const trend = await db.prepare(
    `SELECT date, COALESCE(SUM(visitor_count), 0) as visitors FROM daily_shop_stats WHERE date >= ? AND account_id = ?${shopFilter} GROUP BY date ORDER BY date`
  ).bind(...trendParams).all()

  const topParams = shopId ? [sevenDaysAgo, accountId, shopId] : [sevenDaysAgo, accountId]
  const topProducts = await db.prepare(
    `SELECT p.id, p.name, p.image_url, SUM(ps.view_count) as total_views, SUM(ps.viewer_count) as total_viewers FROM daily_product_stats ps JOIN products p ON ps.product_id = p.id AND p.account_id = ps.account_id WHERE ps.date >= ? AND ps.account_id = ?${shopId ? ' AND ps.shop_id = ?' : ''} GROUP BY ps.product_id ORDER BY total_views DESC LIMIT 10`
  ).bind(...topParams).all()

  // 成交汇总
  const txShopFilter = shopId ? ' AND shop_id = ?' : ''
  const txTodayParams = shopId ? [today, accountId, shopId] : [today, accountId]
  const txYesterdayParams = shopId ? [yesterday, accountId, shopId] : [yesterday, accountId]

  const [todayTx, yesterdayTx] = await Promise.all([
    db.prepare(`SELECT COUNT(*) as count, COALESCE(SUM(CAST(price AS REAL) * quantity), 0) as total_amount FROM transactions WHERE date = ? AND account_id = ?${txShopFilter}`).bind(...txTodayParams).first<{ count: number; total_amount: number }>(),
    db.prepare(`SELECT COUNT(*) as count, COALESCE(SUM(CAST(price AS REAL) * quantity), 0) as total_amount FROM transactions WHERE date = ? AND account_id = ?${txShopFilter}`).bind(...txYesterdayParams).first<{ count: number; total_amount: number }>(),
  ])

  return c.json({
    today: (todayStats?.total as number) || 0,
    yesterday: (yesterdayStats?.total as number) || 0,
    trend: trend.results,
    topProducts: topProducts.results,
    todayTxCount: todayTx?.count || 0,
    todayTxAmount: todayTx?.total_amount || 0,
    yesterdayTxCount: yesterdayTx?.count || 0,
    yesterdayTxAmount: yesterdayTx?.total_amount || 0,
  })
})

// Dashboard 退款汇总
stats.get('/dashboard-refunds', async (c) => {
    const db = c.env.DB
    const accountId = c.get('accountId')
    const shopId = c.req.query('shop_id')

    const today = new Date().toISOString().slice(0, 10)
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10)

    const shopFilter = shopId ? ' AND t.shop_id = ?' : ''
    const [todayRefund, yesterdayRefund] = await Promise.all([
      db.prepare(`SELECT COUNT(*) as count, COALESCE(SUM(CAST(r.price AS REAL) * r.quantity), 0) as total_amount FROM refunds r JOIN transactions t ON r.transaction_id = t.id AND t.account_id = r.account_id WHERE r.date = ? AND r.account_id = ?${shopFilter}`).bind(today, accountId, ...(shopId ? [shopId] : [])).first<{ count: number; total_amount: number }>(),
      db.prepare(`SELECT COUNT(*) as count, COALESCE(SUM(CAST(r.price AS REAL) * r.quantity), 0) as total_amount FROM refunds r JOIN transactions t ON r.transaction_id = t.id AND t.account_id = r.account_id WHERE r.date = ? AND r.account_id = ?${shopFilter}`).bind(yesterday, accountId, ...(shopId ? [shopId] : [])).first<{ count: number; total_amount: number }>(),
    ])

    return c.json({
      todayRefundCount: todayRefund?.count || 0,
      todayRefundAmount: todayRefund?.total_amount || 0,
      yesterdayRefundCount: yesterdayRefund?.count || 0,
      yesterdayRefundAmount: yesterdayRefund?.total_amount || 0,
    })
})

// --- Trend query ---
stats.get('/trend', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const shopId = c.req.query('shop_id')
  const start = c.req.query('start')
  const end = c.req.query('end')

  if (!start || !end) {
    return c.json({ error: '请提供 start 和 end 日期参数' }, 400)
  }

  const conditions = ['ds.account_id = ?', 'ds.date >= ?', 'ds.date <= ?']
  const params: string[] = [accountId, start, end]
  if (shopId) {
    conditions.push('ds.shop_id = ?')
    params.push(shopId)
  }
  const where = conditions.join(' AND ')

  const shopTrend = await db.prepare(
    `SELECT ds.date, ds.visitor_count, s.name as shop_name FROM daily_shop_stats ds JOIN shops s ON ds.shop_id = s.id AND s.account_id = ds.account_id WHERE ${where} ORDER BY ds.date`
  ).bind(...params).all()

  const productTrend = await db.prepare(
    `SELECT ps.date, ps.view_count, ps.viewer_count, p.name as product_name, p.description, p.image_url FROM daily_product_stats ps JOIN products p ON ps.product_id = p.id AND p.account_id = ps.account_id WHERE ps.account_id = ? AND ps.date >= ? AND ps.date <= ?${shopId ? ' AND ps.shop_id = ?' : ''} ORDER BY ps.date`
  ).bind(accountId, start, end, ...(shopId ? [shopId] : [])).all()

  return c.json({ shopTrend: shopTrend.results, productTrend: productTrend.results })
})

// --- Top products ---
stats.get('/top-products', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const shopId = c.req.query('shop_id')
  const start = c.req.query('start')
  const end = c.req.query('end')
  const limit = parseInt(c.req.query('limit') || '10')

  const conditions = ['ps.account_id = ?', 'ps.date >= ?', 'ps.date <= ?']
  const params: string[] = [accountId, start || new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10), end || new Date().toISOString().slice(0, 10)]
  if (shopId) {
    conditions.push('ps.shop_id = ?')
    params.push(shopId)
  }
  const where = conditions.join(' AND ')

  const results = await db.prepare(
    `SELECT p.id, p.name, p.image_url, p.sku, p.price, p.description, SUM(ps.view_count) as total_views, SUM(ps.viewer_count) as total_viewers FROM daily_product_stats ps JOIN products p ON ps.product_id = p.id AND p.account_id = ps.account_id WHERE ${where} GROUP BY ps.product_id ORDER BY total_views DESC LIMIT ?`
  ).bind(...params, limit).all()

  return c.json(results.results)
})

// --- Product ranking by views ---
stats.get('/product-ranking', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const start = c.req.query('start')
  const end = c.req.query('end')
  const shopId = c.req.query('shop_id')
  const labelId = c.req.query('label_id')
  const search = c.req.query('search')
  const limit = parseInt(c.req.query('limit') || '20')
  const page = parseInt(c.req.query('page') || '1')
  const offset = (page - 1) * limit

  // 排序字段白名单，默认按浏览人数降序
  const sortColumnMap: Record<string, string> = {
    views: 'total_views',
    viewers: 'total_viewers',
  }
  const sortByRaw = c.req.query('sort_by') || 'viewers'
  const sortColumn = sortColumnMap[sortByRaw] || 'total_viewers'
  const orderClause = c.req.query('sort_order') === 'asc' ? 'ASC' : 'DESC'

  // start/end 均缺省时不过滤日期 = 全部时间
  const conditions: string[] = ['ps.account_id = ?']
  const params: string[] = [accountId]
  if (start) {
    conditions.push('ps.date >= ?')
    params.push(start)
  }
  if (end) {
    conditions.push('ps.date <= ?')
    params.push(end)
  }
  if (shopId) {
    conditions.push('ps.shop_id = ?')
    params.push(shopId)
  }
  if (labelId) {
    conditions.push('ps.product_id IN (SELECT product_id FROM product_label_relations WHERE account_id = ? AND label_id = ?)')
    params.push(accountId, labelId)
  }
  if (search) {
    conditions.push('p.description LIKE ?')
    params.push(`%${search}%`)
  }
  const where = conditions.length ? conditions.join(' AND ') : '1=1'

  const joinProducts = search ? ' JOIN products p ON ps.product_id = p.id AND p.account_id = ps.account_id' : ''
  const totalRes = await db.prepare(
    `SELECT COUNT(DISTINCT ps.product_id) as total FROM daily_product_stats ps${joinProducts} WHERE ${where}`
  ).bind(...params).first<{ total: number }>()

  // 事务数：与上方一致地按 start/end + shop 过滤
  const txConditions: string[] = ['account_id = ?']
  const txParams: string[] = [accountId]
  if (start) {
    txConditions.push('date >= ?')
    txParams.push(start)
  }
  if (end) {
    txConditions.push('date <= ?')
    txParams.push(end)
  }
  if (shopId) {
    txConditions.push('shop_id = ?')
    txParams.push(shopId)
  }
  const txWhere = `WHERE ${txConditions.join(' AND ')}`
  const txCounts = await db.prepare(
    `SELECT product_id, SUM(quantity) as total_tx_count FROM transactions ${txWhere} GROUP BY product_id`
  ).bind(...txParams).all()
  const txMap = new Map<string, number>()
  for (const t of txCounts.results as any[]) {
    txMap.set(t.product_id, t.total_tx_count)
  }

  const results = await db.prepare(
    `SELECT p.id, p.name, p.image_url, p.sku, p.price, p.description, SUM(ps.view_count) as total_views, SUM(ps.viewer_count) as total_viewers,
      (SELECT pn.content FROM product_notes pn WHERE pn.product_id = p.id AND pn.account_id = p.account_id ORDER BY pn.created_at DESC LIMIT 1) as latest_note_content,
      (SELECT pn.created_at FROM product_notes pn WHERE pn.product_id = p.id AND pn.account_id = p.account_id ORDER BY pn.created_at DESC LIMIT 1) as latest_note_at
     FROM daily_product_stats ps JOIN products p ON ps.product_id = p.id AND p.account_id = ps.account_id WHERE ${where} GROUP BY ps.product_id ORDER BY ${sortColumn} ${orderClause} LIMIT ? OFFSET ?`
  ).bind(...params, limit, offset).all()

  const ranking = (results.results as any[]).map((r) => ({
    ...r,
    total_tx_count: txMap.get(r.id) || 0,
  }))

  return c.json({ items: ranking, total: totalRes?.total || 0, page, limit })
})

// --- Single product daily stats ---
stats.get('/product/:id', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const productId = c.req.param('id')
  const start = c.req.query('start')
  const end = c.req.query('end')

  const product = await db.prepare('SELECT id, name, image_url, sku, description, price FROM products WHERE id = ? AND account_id = ?').bind(productId, accountId).first()
  if (!product) {
    return c.json({ error: '商品不存在' }, 404)
  }

  const conditions = ['account_id = ?', 'date >= ?', 'date <= ?']
  const params: string[] = [
    accountId,
    start || new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10),
    end || new Date().toISOString().slice(0, 10),
  ]
  const where = conditions.join(' AND ')

  const stats = await db.prepare(
    `SELECT date, view_count, viewer_count FROM daily_product_stats WHERE product_id = ? AND ${where} ORDER BY date`
  ).bind(productId, ...params).all()

  const txStats = await db.prepare(
    `SELECT date, SUM(quantity) as tx_count FROM transactions WHERE product_id = ? AND ${where} GROUP BY date`
  ).bind(productId, ...params).all()
  const txMap = new Map<string, number>()
  for (const t of txStats.results as any[]) {
    txMap.set(t.date, t.tx_count)
  }
  const mergedStats = (stats.results as any[]).map((s) => ({
    ...s,
    tx_count: txMap.get(s.date) || 0,
  }))

  // 填充空缺日期
  const statsMap = new Map<string, any>(mergedStats.map((s) => [s.date, s]))
  const startDate = params[1]
  const endDate = params[2]
  const filledStats: any[] = []
  const d = new Date(startDate + 'T00:00:00Z')
  const endD = new Date(endDate + 'T00:00:00Z')
  while (d <= endD) {
    const dateStr = d.toISOString().slice(0, 10)
    filledStats.push(statsMap.get(dateStr) || { date: dateStr, view_count: 0, viewer_count: 0, tx_count: 0 })
    d.setDate(d.getDate() + 1)
  }

  return c.json({ product, stats: filledStats })
})

// --- Import/update shop daily stats ---
stats.post('/import-shop-stats', async (c) => {
  const { shop_id, date, visitor_count } = await c.req.json<{
    shop_id: string
    date: string
    visitor_count: number
  }>()

  if (!shop_id || !date) {
    return c.json({ error: '参数不完整' }, 400)
  }

  const db = c.env.DB
  const accountId = c.get('accountId')
  const shop = await db.prepare('SELECT id FROM shops WHERE id = ? AND account_id = ?').bind(shop_id, accountId).first()
  if (!shop) {
    return c.json({ error: '店铺不存在' }, 400)
  }

  await db.prepare(
    `INSERT INTO daily_shop_stats (id, account_id, shop_id, date, visitor_count) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(shop_id, date) DO UPDATE SET visitor_count = ?`
  ).bind(crypto.randomUUID(), accountId, shop_id, date, visitor_count, visitor_count).run()

  return c.json({ message: '店铺统计已更新', visitor_count })
})

// --- Import visitors for a product ---
stats.post('/import-visitors', async (c) => {
  const { shop_id, product_sku, date, visitors } = await c.req.json<{
    shop_id: string
    product_sku: string
    date: string
    visitors: ExternalVisitor[]
  }>()

  if (!shop_id || !product_sku || !date || !visitors?.length) {
    return c.json({ error: '参数不完整' }, 400)
  }

  const db = c.env.DB
  const accountId = c.get('accountId')
  const shop = await db.prepare('SELECT id FROM shops WHERE id = ? AND account_id = ?').bind(shop_id, accountId).first()
  if (!shop) {
    return c.json({ error: '店铺不存在' }, 400)
  }

  // Find the product by shop_id and sku
  const product = await db
    .prepare('SELECT id FROM products WHERE account_id = ? AND shop_id = ? AND sku = ?')
    .bind(accountId, shop_id, product_sku)
    .first<{ id: string }>()

  if (!product) {
    return c.json({ error: `商品不存在: ${product_sku}` }, 404)
  }

  let imported = 0

  for (const v of visitors) {
    if (!v.id) continue

    // Upsert visitor
    await db.prepare(
      `INSERT INTO visitors (id, account_id, ext_visitor_id, nick_name, icon_url, city_name, description)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(account_id, ext_visitor_id) DO UPDATE SET
         nick_name = COALESCE(?, nick_name),
         icon_url = COALESCE(?, icon_url),
         city_name = COALESCE(?, city_name),
         description = COALESCE(?, description),
         updated_at = datetime('now')`
    )
      .bind(
        crypto.randomUUID(), accountId, v.id,
        v.nickName || '', v.iconUrl || '', v.cityName || '', v.description || '',
        v.nickName || null, v.iconUrl || null, v.cityName || null, v.description || null,
      )
      .run()

    // Get visitor internal id
    const visitor = await db
      .prepare('SELECT id FROM visitors WHERE account_id = ? AND ext_visitor_id = ?')
      .bind(accountId, v.id)
      .first<{ id: string }>()

    if (!visitor) continue

    // Insert relation with visit_count=1 (ignore if duplicate)
    await db.prepare(
      `INSERT OR IGNORE INTO product_visitor_relations (id, account_id, product_id, visitor_id, date, visit_count)
       VALUES (?, ?, ?, ?, ?, 1)`
    )
      .bind(crypto.randomUUID(), accountId, product.id, visitor.id, date)
      .run()

    imported++
  }

  return c.json({ message: '访客数据导入成功', imported_visitors: imported })
})

// --- Import single visitor's browsed products ---
stats.post('/import-by-visitor', async (c) => {
  const { shop_id, date, visitor, product_visits } = await c.req.json<{
    shop_id: string
    date: string
    visitor: {
      uid: string
      nick_name: string | null
      iconUrl: string | null
    }
    product_visits: {
      code: string
      description: string | null
      picUrl: string | null
      pid: string | null
      visit_count: number
    }[]
  }>()

  if (!shop_id || !date || !visitor?.uid || !product_visits?.length) {
    return c.json({ error: '参数不完整' }, 400)
  }

  const db = c.env.DB
  const accountId = c.get('accountId')
  const shop = await db.prepare('SELECT id FROM shops WHERE id = ? AND account_id = ?').bind(shop_id, accountId).first()
  if (!shop) {
    return c.json({ error: '店铺不存在' }, 400)
  }

  // Upsert visitor
  await db.prepare(
    `INSERT INTO visitors (id, account_id, ext_visitor_id, nick_name, icon_url)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(account_id, ext_visitor_id) DO UPDATE SET
       nick_name = COALESCE(?, nick_name),
       icon_url = COALESCE(?, icon_url),
       updated_at = datetime('now')`
  ).bind(
    crypto.randomUUID(), accountId, visitor.uid, visitor.nick_name || '', visitor.iconUrl || '',
    visitor.nick_name || null, visitor.iconUrl || null,
  ).run()

  const visitorRow = await db
    .prepare('SELECT id FROM visitors WHERE account_id = ? AND ext_visitor_id = ?')
    .bind(accountId, visitor.uid)
    .first<{ id: string }>()

  if (!visitorRow) {
    return c.json({ error: '访客创建失败' }, 500)
  }

  let imported = 0
  const aliCreds = await getAliyizhanCredentials(db, accountId)
  const yxcCreds = await getYxcappCredentials(db, accountId)

  for (const pv of product_visits) {
    if (!pv.code) continue

    // 检查商品是否已存在
    const existingProduct = await db
      .prepare('SELECT id FROM products WHERE account_id = ? AND shop_id = ? AND sku = ?')
      .bind(accountId, shop_id, pv.code)
      .first<{ id: string }>()

    let productId: string | undefined

    if (existingProduct) {
      // 商品已存在，跳过创建/更新，使用现有商品ID
      productId = existingProduct.id
    } else {
      // 商品不存在，创建新商品
      const price = await extractPriceWithApi(pv.description || '', pv.code, aliCreds)

      await db.prepare(
        `INSERT INTO products (id, account_id, shop_id, name, image_url, description, sku, price) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        crypto.randomUUID(), accountId, shop_id, pv.code, pv.picUrl || '', pv.description || '', pv.code, price,
      ).run()

      const newProduct = await db
        .prepare('SELECT id FROM products WHERE account_id = ? AND shop_id = ? AND sku = ?')
        .bind(accountId, shop_id, pv.code)
        .first<{ id: string }>()

      if (newProduct) {
        productId = newProduct.id
        // 同步商品 label
        await syncProductLabel(db, accountId, productId, pv.code, yxcCreds).catch(() => {})
      }
    }

    if (!productId) continue

    // Upsert relation with visit_count
    await db.prepare(
      `INSERT INTO product_visitor_relations (id, account_id, product_id, visitor_id, date, visit_count)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(product_id, visitor_id, date) DO UPDATE SET visit_count = ?`
    ).bind(
      crypto.randomUUID(), accountId, productId, visitorRow.id, date, pv.visit_count, pv.visit_count,
    ).run()

    imported++
  }

  return c.json({ message: '访客商品数据导入成功', imported })
})

// --- Recalculate product daily stats from visitor relations ---
stats.post('/recalculate-product-stats', async (c) => {
  const { shop_id, product_sku, date } = await c.req.json<{
    shop_id: string
    product_sku: string
    date: string
  }>()

  if (!shop_id || !product_sku || !date) {
    return c.json({ error: '参数不完整' }, 400)
  }

  const db = c.env.DB
  const accountId = c.get('accountId')

  const product = await db
    .prepare('SELECT id FROM products WHERE account_id = ? AND shop_id = ? AND sku = ?')
    .bind(accountId, shop_id, product_sku)
    .first<{ id: string }>()

  if (!product) {
    return c.json({ error: `商品不存在: ${product_sku}` }, 404)
  }

  // 从 product_visitor_relations 聚合统计
  const agg = await db.prepare(
    `SELECT COALESCE(SUM(visit_count), 0) as total_views, COUNT(*) as total_viewers
     FROM product_visitor_relations WHERE account_id = ? AND product_id = ? AND date = ?`
  ).bind(accountId, product.id, date).first<{ total_views: number; total_viewers: number }>()

  const view_count = agg?.total_views || 0
  const viewer_count = agg?.total_viewers || 0

  // Upsert daily_product_stats
  await db.prepare(
    `INSERT INTO daily_product_stats (id, account_id, product_id, shop_id, date, view_count, viewer_count)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(product_id, date) DO UPDATE SET view_count = ?, viewer_count = ?`
  ).bind(
    crypto.randomUUID(), accountId, product.id, shop_id, date, view_count, viewer_count,
    view_count, viewer_count,
  ).run()

  return c.json({ message: '统计已更新', product_sku, view_count, viewer_count })
})

// --- Get visitors for a product on a date ---
stats.get('/product/:id/visitors', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const productId = c.req.param('id')
  const date = c.req.query('date')

  const conditions = ['pvr.account_id = ?', 'pvr.product_id = ?']
  const params: string[] = [accountId, productId]

  if (date) {
    conditions.push('pvr.date = ?')
    params.push(date)
  }

  const where = conditions.join(' AND ')

  const results = await db.prepare(
    `SELECT v.id, v.ext_visitor_id, v.nick_name, v.icon_url, v.city_name, v.description, pvr.date, pvr.visit_count
     FROM product_visitor_relations pvr
     JOIN visitors v ON pvr.visitor_id = v.id AND v.account_id = pvr.account_id
     WHERE ${where}
     ORDER BY pvr.date DESC, v.nick_name`
  )
    .bind(...params)
    .all()

  return c.json(results.results)
})

// --- Get all visitors (paginated) ---
stats.get('/visitors', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const page = parseInt(c.req.query('page') || '1')
  const limit = parseInt(c.req.query('limit') || '30')
  const offset = (page - 1) * limit
  const search = c.req.query('search')

  let where = 'v.account_id = ?'
  const params: string[] = [accountId]

  if (search) {
    where += ' AND (v.nick_name LIKE ? OR v.description LIKE ? OR v.city_name LIKE ?)'
    params.push(`%${search}%`, `%${search}%`, `%${search}%`)
  }

  const visitDate = c.req.query('date')

  // 日期筛选：用子查询避免 JOIN 笛卡尔积
  const dateFilter = visitDate
    ? ` AND v.id IN (SELECT visitor_id FROM product_visitor_relations WHERE account_id = ? AND date = ?)`
    : ''
  if (visitDate) params.push(accountId, visitDate)

  const total = await db.prepare(
    `SELECT COUNT(*) as count FROM visitors v WHERE ${where}${dateFilter}`
  ).bind(...params).first<{ count: number }>()

  const results = await db.prepare(
    `SELECT v.*, COALESCE(SUM(pvr.visit_count), 0) as visit_count
     FROM visitors v
     LEFT JOIN product_visitor_relations pvr ON v.id = pvr.visitor_id AND pvr.account_id = v.account_id${visitDate ? ' AND pvr.date = ?' : ''}
     WHERE ${where}${dateFilter}
     GROUP BY v.id
     ORDER BY visit_count DESC, v.updated_at DESC
     LIMIT ? OFFSET ?`
  ).bind(...(visitDate ? [visitDate] : []), ...params, limit, offset).all()

  return c.json({
    visitors: results.results,
    total: total?.count || 0,
    page,
    limit,
  })
})

// --- Get products visited by a visitor ---
stats.get('/visitors/:id/products', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const visitorId = c.req.param('id')

  const results = await db.prepare(
    `SELECT p.id, p.name, p.image_url, p.sku, p.price, p.description, pvr.date, pvr.visit_count
     FROM product_visitor_relations pvr
     JOIN products p ON pvr.product_id = p.id AND p.account_id = pvr.account_id
     WHERE pvr.account_id = ? AND pvr.visitor_id = ?
     ORDER BY pvr.date DESC, pvr.visit_count DESC`
  ).bind(accountId, visitorId).all()

  return c.json(results.results)
})

// --- Transactions CRUD ---

// Create transaction
stats.post('/transactions', async (c) => {
  const { product_id, shop_id, price, quantity, date, note, purchase_price } = await c.req.json<{
    product_id: string
    shop_id: string
    price: string
    quantity?: number
    date: string
    note?: string
    purchase_price?: string
  }>()

  if (!product_id || !shop_id || !price || !date) {
    return c.json({ error: '参数不完整' }, 400)
  }

  const db = c.env.DB
  const accountId = c.get('accountId')
  const id = crypto.randomUUID()

  const product = await db.prepare('SELECT id FROM products WHERE id = ? AND account_id = ?').bind(product_id, accountId).first()
  const shop = await db.prepare('SELECT id FROM shops WHERE id = ? AND account_id = ?').bind(shop_id, accountId).first()
  if (!product || !shop) {
    return c.json({ error: '商品或店铺不存在' }, 400)
  }

  await db.prepare(
    'INSERT INTO transactions (id, account_id, product_id, shop_id, price, quantity, date, note, purchase_price) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(id, accountId, product_id, shop_id, price, quantity || 1, date, note || '', purchase_price || '').run()

  return c.json({ id, product_id, shop_id, price, quantity: quantity || 1, date, note: note || '', purchase_price: purchase_price || '' })
})

// 编辑成交（成交价 / 数量 / 日期 / 备注 / 拿货价）
stats.put('/transactions/:id', async (c) => {
  const { price, quantity, date, note, purchase_price } = await c.req.json<{
    price: string
    quantity?: number
    date: string
    note?: string
    purchase_price?: string
  }>()

  if (!price || !date) {
    return c.json({ error: '参数不完整' }, 400)
  }

  const db = c.env.DB
  const accountId = c.get('accountId')
  await db.prepare(
    'UPDATE transactions SET price = ?, quantity = ?, date = ?, note = ?, purchase_price = ? WHERE id = ? AND account_id = ?'
  ).bind(price, quantity || 1, date, note || '', purchase_price || '', c.req.param('id'), accountId).run()

  return c.json({ message: '更新成功' })
})

// List transactions
stats.get('/transactions', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const shopId = c.req.query('shop_id')
  const productId = c.req.query('product_id')
  const start = c.req.query('start')
  const end = c.req.query('end')
  const search = c.req.query('search')
  const labelId = c.req.query('label_id')
  const page = Math.max(1, parseInt(c.req.query('page') || '1'))
  const limit = Math.max(1, parseInt(c.req.query('limit') || '30'))
  const offset = (page - 1) * limit

  const conditions: string[] = ['t.account_id = ?']
  const params: string[] = [accountId]

  if (shopId) { conditions.push('t.shop_id = ?'); params.push(shopId) }
  if (productId) { conditions.push('t.product_id = ?'); params.push(productId) }
  if (start) { conditions.push('t.date >= ?'); params.push(start) }
  if (end) { conditions.push('t.date <= ?'); params.push(end) }
  if (search) { conditions.push('p.description LIKE ?'); params.push(`%${search}%`) }
  if (labelId) { conditions.push('t.product_id IN (SELECT product_id FROM product_label_relations WHERE account_id = ? AND label_id = ?)'); params.push(accountId, labelId) }

  const where = `WHERE ${conditions.join(' AND ')}`

  const total = await db.prepare(
    `SELECT COUNT(*) as count FROM transactions t JOIN products p ON t.product_id = p.id AND p.account_id = t.account_id ${where}`
  ).bind(...params).first<{ count: number }>()

  // 所选时间范围内的汇总（不分页）。成交额/数量为全部订单；
  // 利润仅统计「有拿货价」的订单（无拿货价的订单不计入利润，避免虚高）
  const summaryRow = await db.prepare(
    `SELECT
       COALESCE(SUM(t.quantity), 0) as total_quantity,
       COALESCE(SUM(CAST(t.price AS REAL) * t.quantity), 0) as total_amount,
       COALESCE(SUM(CASE WHEN t.purchase_price != '' THEN CAST(t.price AS REAL) * t.quantity ELSE 0 END), 0) as pp_amount,
       COALESCE(SUM(CASE WHEN t.purchase_price != '' THEN CAST(t.purchase_price AS REAL) * t.quantity ELSE 0 END), 0) as pp_cost
     FROM transactions t JOIN products p ON t.product_id = p.id AND p.account_id = t.account_id ${where}`
  ).bind(...params).first<{ total_quantity: number; total_amount: number; pp_amount: number; pp_cost: number }>()

  const refundSummary = await db.prepare(
    `SELECT
       COALESCE(SUM(r.quantity), 0) as total_refund_quantity,
       COALESCE(SUM(CAST(r.price AS REAL) * r.quantity), 0) as total_refund_amount,
       COUNT(r.id) as total_refund_count,
       COALESCE(SUM(CASE WHEN t.purchase_price != '' THEN CAST(r.price AS REAL) * r.quantity ELSE 0 END), 0) as pp_refund,
       COALESCE(SUM(CASE WHEN t.purchase_price != '' THEN CAST(t.purchase_price AS REAL) * r.quantity ELSE 0 END), 0) as pp_refund_cost
     FROM refunds r
     JOIN transactions t ON r.transaction_id = t.id AND t.account_id = r.account_id
     JOIN products p ON t.product_id = p.id AND p.account_id = t.account_id
     ${where}`
  ).bind(...params).first<{ total_refund_quantity: number; total_refund_amount: number; total_refund_count: number; pp_refund: number; pp_refund_cost: number }>()

  const ppAmount = summaryRow?.pp_amount || 0
  const ppCost = summaryRow?.pp_cost || 0
  const ppRefund = refundSummary?.pp_refund || 0
  const ppRefundCost = refundSummary?.pp_refund_cost || 0
  // 净利润 = 有拿货价订单的（成交额 − 拿货成本 − 退款额 + 退回货物的拿货成本）；
  // 退款即退货、库存收回，故退款那部分的拿货成本需加回，避免成本被重复扣减；无拿货价订单不计入
  const summary = {
    total_quantity: summaryRow?.total_quantity || 0,
    total_amount: summaryRow?.total_amount || 0,
    total_cost: ppCost,
    total_refund_amount: refundSummary?.total_refund_amount || 0,
    total_profit: ppAmount - ppCost - ppRefund + ppRefundCost,
    total_refund_quantity: refundSummary?.total_refund_quantity || 0,
    total_refund_count: refundSummary?.total_refund_count || 0,
  }

  const results = await db.prepare(
    `SELECT t.*, p.name as product_name, p.image_url, p.sku, p.description, s.name as shop_name,
       COALESCE(SUM(r.quantity), 0) as refund_quantity,
       COUNT(r.id) as refund_count
     FROM transactions t
     JOIN products p ON t.product_id = p.id AND p.account_id = t.account_id
     JOIN shops s ON t.shop_id = s.id AND s.account_id = t.account_id
     LEFT JOIN refunds r ON t.id = r.transaction_id AND r.account_id = t.account_id
     ${where}
     GROUP BY t.id
     ORDER BY t.date DESC, t.created_at DESC
     LIMIT ? OFFSET ?`
  ).bind(...params, limit, offset).all()

  return c.json({
    items: results.results,
    total: total?.count || 0,
    page,
    limit,
    summary,
  })
})

// Delete transaction
stats.delete('/transactions/:id', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  await db.prepare('DELETE FROM transactions WHERE id = ? AND account_id = ?').bind(c.req.param('id'), accountId).run()
  return c.json({ message: '删除成功' })
})

// Transaction trend
stats.get('/transactions/trend', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const shopId = c.req.query('shop_id')
  const start = c.req.query('start')
  const end = c.req.query('end')

  if (!start || !end) {
    return c.json({ error: '请提供 start 和 end 日期参数' }, 400)
  }

  const conditions = ['account_id = ?', 'date >= ?', 'date <= ?']
  const params: string[] = [accountId, start, end]
  if (shopId) { conditions.push('shop_id = ?'); params.push(shopId) }
  const where = `WHERE ${conditions.join(' AND ')}`

  const results = await db.prepare(
    `SELECT date, COUNT(*) as tx_count, COALESCE(SUM(CAST(price AS REAL) * quantity), 0) as tx_amount FROM transactions ${where} GROUP BY date ORDER BY date`
  ).bind(...params).all()

  return c.json(results.results)
})

// --- Refunds CRUD ---

// Create refund
stats.post('/refunds', async (c) => {
  const { transaction_id, price, quantity, date, note } = await c.req.json<{
    transaction_id: string
    price: string
    quantity?: number
    date: string
    note?: string
  }>()

  if (!transaction_id || !price || !date) {
    return c.json({ error: '参数不完整' }, 400)
  }

  const db = c.env.DB
  const accountId = c.get('accountId')

  const tx = await db.prepare('SELECT * FROM transactions WHERE id = ? AND account_id = ?').bind(transaction_id, accountId).first()
  if (!tx) {
    return c.json({ error: '成交记录不存在' }, 404)
  }

  const id = crypto.randomUUID()
  await db.prepare(
    'INSERT INTO refunds (id, account_id, transaction_id, price, quantity, date, note) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind(id, accountId, transaction_id, price, quantity || 1, date, note || '').run()

  return c.json({ id, transaction_id, price, quantity: quantity || 1, date, note: note || '' })
})

// List refunds
stats.get('/refunds', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const start = c.req.query('start')
  const end = c.req.query('end')
  const shopId = c.req.query('shop_id')

  const conditions: string[] = ['r.account_id = ?']
  const params: string[] = [accountId]

  if (start) { conditions.push('r.date >= ?'); params.push(start) }
  if (end) { conditions.push('r.date <= ?'); params.push(end) }
  if (shopId) { conditions.push('t.shop_id = ?'); params.push(shopId) }

  const where = `WHERE ${conditions.join(' AND ')}`

  const results = await db.prepare(
    `SELECT r.*, p.name as product_name, p.image_url, p.sku, t.price as tx_price, t.quantity as tx_quantity, t.date as tx_date
     FROM refunds r
     JOIN transactions t ON r.transaction_id = t.id AND t.account_id = r.account_id
     JOIN products p ON t.product_id = p.id AND p.account_id = t.account_id
     ${where}
     ORDER BY r.date DESC, r.created_at DESC`
  ).bind(...params).all()

  return c.json(results.results)
})

// Delete refund
stats.delete('/refunds/:id', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  await db.prepare('DELETE FROM refunds WHERE id = ? AND account_id = ?').bind(c.req.param('id'), accountId).run()
  return c.json({ message: '删除成功' })
})

// --- Label daily visitor/view trend ---
stats.get('/label-trend', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const labelIdsRaw = c.req.query('label_ids') || ''
  const start = c.req.query('start')
  const end = c.req.query('end')
  const shopId = c.req.query('shop_id')

  const labelIds = labelIdsRaw.split(',').map((s) => s.trim()).filter(Boolean)
  if (labelIds.length === 0 || !start || !end) {
    return c.json({ items: [] })
  }

  const placeholders = labelIds.map(() => '?').join(',')
  const conditions = ['pl.account_id = ?', `pl.label_id IN (${placeholders})`, 'pvr.account_id = ?', 'pvr.date >= ?', 'pvr.date <= ?']
  const params: string[] = [accountId, ...labelIds, accountId, start, end]
  if (shopId) {
    conditions.push('p.shop_id = ?')
    params.push(shopId)
  }
  const where = conditions.join(' AND ')

  const rows = await db.prepare(
    `SELECT pvr.date, pl.label_id, pl.label_name, pl.sort,
            COUNT(DISTINCT pvr.visitor_id) AS visitor_count,
            COALESCE(SUM(pvr.visit_count), 0) AS view_count
     FROM product_visitor_relations pvr
     JOIN product_label_relations plr ON pvr.product_id = plr.product_id AND pvr.account_id = plr.account_id
     JOIN product_labels pl ON plr.label_id = pl.label_id AND plr.account_id = pl.account_id
     JOIN products p ON pvr.product_id = p.id AND pvr.account_id = p.account_id
     WHERE ${where}
     GROUP BY pvr.date, pl.label_id
     ORDER BY pvr.date, pl.sort`
  ).bind(...params).all<{ date: string; label_id: string; label_name: string; sort: number; visitor_count: number; view_count: number }>()

  // 补齐每个 label × 每个日期的缺失行
  const labelMeta = new Map<string, { label_name: string; sort: number }>()
  for (const r of rows.results) {
    if (!labelMeta.has(r.label_id)) {
      labelMeta.set(r.label_id, { label_name: r.label_name, sort: r.sort })
    }
  }
  // 把请求里的 label_id 也补进 meta（即使无数据也展示），按 sort 升序、未知的排末尾
  for (const id of labelIds) {
    if (!labelMeta.has(id)) labelMeta.set(id, { label_name: id, sort: Number.MAX_SAFE_INTEGER })
  }
  const orderedLabelIds = [...labelMeta.entries()]
    .sort((a, b) => a[1].sort - b[1].sort)
    .map(([id]) => id)

  const indexed = new Map<string, { visitor_count: number; view_count: number }>()
  for (const r of rows.results) {
    indexed.set(`${r.date}|${r.label_id}`, { visitor_count: r.visitor_count, view_count: r.view_count })
  }

  const items: LabelTrendItem[] = []
  const cur = new Date(start + 'T00:00:00Z')
  const endD = new Date(end + 'T00:00:00Z')
  while (cur <= endD) {
    const ds = cur.toISOString().slice(0, 10)
    for (const id of orderedLabelIds) {
      const meta = labelMeta.get(id)!
      const hit = indexed.get(`${ds}|${id}`)
      items.push({
        date: ds,
        label_id: id,
        label_name: meta.label_name,
        visitor_count: hit?.visitor_count ?? 0,
        view_count: hit?.view_count ?? 0,
      })
    }
    cur.setDate(cur.getDate() + 1)
  }

  return c.json({ items })
})

// --- Label daily transaction trend ---
stats.get('/label-tx-trend', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const labelIdsRaw = c.req.query('label_ids') || ''
  const start = c.req.query('start')
  const end = c.req.query('end')
  const shopId = c.req.query('shop_id')

  const labelIds = labelIdsRaw.split(',').map((s) => s.trim()).filter(Boolean)
  if (labelIds.length === 0 || !start || !end) {
    return c.json({ items: [] })
  }

  const placeholders = labelIds.map(() => '?').join(',')
  const conditions = ['pl.account_id = ?', `pl.label_id IN (${placeholders})`, 't.account_id = ?', 't.date >= ?', 't.date <= ?']
  const params: string[] = [accountId, ...labelIds, accountId, start, end]
  if (shopId) {
    conditions.push('t.shop_id = ?')
    params.push(shopId)
  }
  const where = conditions.join(' AND ')

  const rows = await db.prepare(
    `SELECT t.date, pl.label_id, pl.label_name, pl.sort,
            COUNT(*) AS tx_count,
            COALESCE(SUM(CAST(t.price AS REAL) * t.quantity), 0) AS tx_amount
     FROM transactions t
     JOIN product_label_relations plr ON t.product_id = plr.product_id AND t.account_id = plr.account_id
     JOIN product_labels pl ON plr.label_id = pl.label_id AND plr.account_id = pl.account_id
     WHERE ${where}
     GROUP BY t.date, pl.label_id
     ORDER BY t.date, pl.sort`
  ).bind(...params).all<{ date: string; label_id: string; label_name: string; sort: number; tx_count: number; tx_amount: number }>()

  // 补齐每个 label × 每个日期的缺失行
  const labelMeta = new Map<string, { label_name: string; sort: number }>()
  for (const r of rows.results) {
    if (!labelMeta.has(r.label_id)) {
      labelMeta.set(r.label_id, { label_name: r.label_name, sort: r.sort })
    }
  }
  for (const id of labelIds) {
    if (!labelMeta.has(id)) labelMeta.set(id, { label_name: id, sort: Number.MAX_SAFE_INTEGER })
  }
  const orderedLabelIds = [...labelMeta.entries()]
    .sort((a, b) => a[1].sort - b[1].sort)
    .map(([id]) => id)

  const indexed = new Map<string, { tx_count: number; tx_amount: number }>()
  for (const r of rows.results) {
    indexed.set(`${r.date}|${r.label_id}`, { tx_count: r.tx_count, tx_amount: r.tx_amount })
  }

  const items: LabelTxTrendItem[] = []
  const cur = new Date(start + 'T00:00:00Z')
  const endD = new Date(end + 'T00:00:00Z')
  while (cur <= endD) {
    const ds = cur.toISOString().slice(0, 10)
    for (const id of orderedLabelIds) {
      const meta = labelMeta.get(id)!
      const hit = indexed.get(`${ds}|${id}`)
      items.push({
        date: ds,
        label_id: id,
        label_name: meta.label_name,
        tx_count: hit?.tx_count ?? 0,
        tx_amount: hit?.tx_amount ?? 0,
      })
    }
    cur.setDate(cur.getDate() + 1)
  }

  return c.json({ items })
})

// --- Label 某天按商品拆分的浏览记录（点击趋势图某个点时调用）---
stats.get('/label-products', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const labelId = c.req.query('label_id')
  const date = c.req.query('date')
  const shopId = c.req.query('shop_id')

  if (!labelId || !date) {
    return c.json({ items: [] })
  }

  const conditions = ['pvr.account_id = ?', 'plr.label_id = ?', 'pvr.date = ?']
  const params: string[] = [accountId, labelId, date]
  if (shopId) {
    conditions.push('p.shop_id = ?')
    params.push(shopId)
  }
  const where = conditions.join(' AND ')

  const rows = await db.prepare(
    `SELECT p.id, p.name, p.image_url, p.sku, p.price, p.description, p.shop_id,
            COUNT(DISTINCT pvr.visitor_id) AS visitor_count,
            COALESCE(SUM(pvr.visit_count), 0) AS view_count
     FROM product_visitor_relations pvr
     JOIN products p ON pvr.product_id = p.id AND p.account_id = pvr.account_id
     JOIN product_label_relations plr ON pvr.product_id = plr.product_id AND pvr.account_id = plr.account_id
     WHERE ${where}
     GROUP BY p.id
     ORDER BY visitor_count DESC`
  ).bind(...params).all<LabelProductStat>()

  return c.json({ items: rows.results })
})

// --- 全部 label 的销量汇总（独立时间范围，留空表示全部时间）---
stats.get('/label-sales', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const start = c.req.query('start')
  const end = c.req.query('end')
  const shopId = c.req.query('shop_id')

  // 日期/店铺条件放在 LEFT JOIN 的 ON 子句，避免把无销量的 label 过滤掉
  const onConditions: string[] = []
  const params: string[] = []
  if (start) {
    onConditions.push('t.date >= ?')
    params.push(start)
  }
  if (end) {
    onConditions.push('t.date <= ?')
    params.push(end)
  }
  if (shopId) {
    onConditions.push('t.shop_id = ?')
    params.push(shopId)
  }
  const onClause = onConditions.length ? ` AND ${onConditions.join(' AND ')}` : ''

  const rows = await db.prepare(
    `SELECT pl.label_id, pl.label_name, pl.sort,
            COALESCE(SUM(t.quantity), 0) AS tx_quantity
     FROM product_labels pl
     LEFT JOIN product_label_relations plr ON pl.label_id = plr.label_id AND pl.account_id = plr.account_id
     LEFT JOIN transactions t ON plr.product_id = t.product_id AND t.account_id = pl.account_id${onClause}
     WHERE pl.account_id = ? AND pl.label_id != '__NONE__'
     GROUP BY pl.account_id, pl.label_id, pl.label_name, pl.sort
     ORDER BY tx_quantity DESC, pl.sort`
  ).bind(...params, accountId).all<LabelSalesItem>()

  return c.json({ items: rows.results })
})

// --- 某 label 在区间内的销售商品（按销量降序，点击“详情”时调用）---
stats.get('/label-sales-products', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const labelId = c.req.query('label_id')
  const start = c.req.query('start')
  const end = c.req.query('end')
  const shopId = c.req.query('shop_id')

  if (!labelId) {
    return c.json({ items: [] })
  }

  const conditions = ['plr.account_id = ?', 'plr.label_id = ?']
  const params: string[] = [accountId, labelId]
  if (start) {
    conditions.push('t.date >= ?')
    params.push(start)
  }
  if (end) {
    conditions.push('t.date <= ?')
    params.push(end)
  }
  if (shopId) {
    conditions.push('t.shop_id = ?')
    params.push(shopId)
  }
  const where = conditions.join(' AND ')

  const rows = await db.prepare(
    `SELECT p.id, p.name, p.image_url, p.sku, p.description,
            COALESCE(SUM(t.quantity), 0) AS tx_quantity
     FROM transactions t
     JOIN products p ON t.product_id = p.id AND p.account_id = t.account_id
     JOIN product_label_relations plr ON t.product_id = plr.product_id AND t.account_id = plr.account_id
     WHERE ${where}
     GROUP BY p.id
     ORDER BY tx_quantity DESC`
  ).bind(...params).all<LabelSalesProduct>()

  return c.json({ items: rows.results })
})

export default stats
