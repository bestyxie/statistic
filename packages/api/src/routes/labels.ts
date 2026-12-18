import { Hono } from 'hono'
import { syncProductLabel, LABEL_API } from '../utils/label'
import { buildYxcappHeaders } from '../utils/yxcapp'
import { getYxcappCredentials } from '../utils/credentials'
import type { RouteEnv } from '../utils/account'

const LABELS_API = 'https://yxcapp.cn/productType/getUserlabelsWithProduct.action'

const labels = new Hono<RouteEnv>()

// 获取当前账号所有 label
labels.get('/', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const result = await db.prepare("SELECT * FROM product_labels WHERE account_id = ? AND label_id != '__NONE__' ORDER BY sort ASC").bind(accountId).all()
  return c.json(result.results)
})

// 从外部 API 导入所有 label 定义
labels.post('/import', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const creds = await getYxcappCredentials(db, accountId)
  if (!creds.holder || !creds.cookie) {
    return c.json({ error: '请先在凭证设置中配置 yxcapp 凭证' }, 400)
  }
  const uid = creds.holder

  const resp = await fetch(LABELS_API, {
    method: 'POST',
    headers: buildYxcappHeaders(creds.cookie),
    body: JSON.stringify({ uid }),
  })

  const json = await resp.json<{ data: { label_id: string; label_name: string; sort: number; uid: string; productCount: number }[]; success: boolean }>()
  if (!json?.success || !json.data?.length) {
    return c.json({ error: '导入失败：外部 API 无数据' }, 502)
  }

  let imported = 0
  for (const item of json.data) {
    if (!item.label_id) continue
    await db.prepare(
      `INSERT INTO product_labels (account_id, label_id, label_name, sort, uid, product_count)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(account_id, label_id) DO UPDATE SET label_name = ?, sort = ?, product_count = ?, updated_at = datetime('now')`
    ).bind(
      accountId, item.label_id, item.label_name, item.sort || 0, item.uid || uid, item.productCount || 0,
      item.label_name, item.sort || 0, item.productCount || 0,
    ).run()
    imported++
  }

  return c.json({ message: '导入成功', imported })
})

// 分批同步商品 label（每批 batch_size 个，默认 5）
labels.post('/sync-products', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const batchSize = Math.min(Math.max(parseInt(c.req.query('batch_size') || '5'), 1), 20)
  const creds = await getYxcappCredentials(db, accountId)
  if (!creds.cookie) {
    return c.json({ error: '请先在凭证设置中配置 yxcapp 凭证' }, 400)
  }

  // 统计总数和未关联数
  const totalRes = await db
    .prepare('SELECT COUNT(*) as total FROM products WHERE account_id = ? AND sku != ""')
    .bind(accountId)
    .first<{ total: number }>()
  const total = totalRes?.total || 0

  // 取一批没有真实 label 的商品（哨兵记录超过 1 天也算）
  const oneDayAgo = new Date(Date.now() - 86400000).toISOString().slice(0, 19).replace('T', ' ')
  const products = await db.prepare(
    `SELECT p.id, p.sku FROM products p
     WHERE p.account_id = ? AND p.sku != ''
       AND p.id NOT IN (
         SELECT product_id FROM product_label_relations WHERE account_id = ? AND label_id != '__NONE__'
       )
       AND p.id NOT IN (
         SELECT product_id FROM product_label_relations
         WHERE account_id = ? AND label_id = '__NONE__' AND created_at > ?
       )
     LIMIT ?`
  ).bind(accountId, accountId, accountId, oneDayAgo, batchSize).all<{ id: string; sku: string }>()

  let synced = 0
  for (const p of products.results) {
    await syncProductLabel(db, accountId, p.id, p.sku, creds)
    // 检查是否关联成功（含哨兵）
    const linked = await db
      .prepare('SELECT id FROM product_label_relations WHERE account_id = ? AND product_id = ? LIMIT 1')
      .bind(accountId, p.id).first()
    if (linked) synced++
  }

  // 重新计算 remaining：没有真实 label 且哨兵未过期的商品
  const remainRes = await db.prepare(
    `SELECT COUNT(*) as cnt FROM products p
     WHERE p.account_id = ? AND p.sku != ''
       AND p.id NOT IN (
         SELECT product_id FROM product_label_relations WHERE account_id = ? AND label_id != '__NONE__'
       )
       AND p.id NOT IN (
         SELECT product_id FROM product_label_relations
         WHERE account_id = ? AND label_id = '__NONE__' AND created_at > ?
       )`
  ).bind(accountId, accountId, accountId, oneDayAgo).first<{ cnt: number }>()

  return c.json({ synced, total, remaining: remainRes?.cnt || 0, attempted: products.results.map((p) => p.sku) })
})

// 获取某商品的标签
labels.get('/product/:productId', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const productId = c.req.param('productId')
  const result = await db.prepare(
    `SELECT pl.label_id, pl.label_name FROM product_label_relations plr
     JOIN product_labels pl ON plr.label_id = pl.label_id AND pl.account_id = plr.account_id
     JOIN products p ON plr.product_id = p.id AND p.account_id = plr.account_id
     WHERE plr.product_id = ? AND plr.account_id = ? AND plr.label_id != '__NONE__'`
  ).bind(productId, accountId).all()
  return c.json(result.results)
})

// 设置某商品的标签（全量替换）
labels.put('/product/:productId', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const productId = c.req.param('productId')
  const { label_ids } = await c.req.json<{ label_ids: string[] }>()

  const product = await db.prepare('SELECT id FROM products WHERE id = ? AND account_id = ?').bind(productId, accountId).first()
  if (!product) {
    return c.json({ error: '商品不存在' }, 404)
  }

  for (const labelId of (label_ids || [])) {
    const label = await db.prepare('SELECT label_id FROM product_labels WHERE account_id = ? AND label_id = ?').bind(accountId, labelId).first()
    if (!label) {
      return c.json({ error: `标签不存在: ${labelId}` }, 400)
    }
  }

  // 删除旧的关联（排除哨兵）
  await db.prepare("DELETE FROM product_label_relations WHERE account_id = ? AND product_id = ? AND label_id != '__NONE__'")
    .bind(accountId, productId).run()

  // 插入新关联
  for (const labelId of (label_ids || [])) {
    await db.prepare(
      'INSERT OR IGNORE INTO product_label_relations (id, account_id, product_id, label_id) VALUES (?, ?, ?, ?)'
    ).bind(crypto.randomUUID(), accountId, productId, labelId).run()
  }

  return c.json({ message: '更新成功' })
})

// 测试单个 SKU 调用外部 API（调试用）
labels.post('/test-sku', async (c) => {
  const { sku } = await c.req.json<{ sku: string }>()
  if (!sku) return c.json({ error: '请提供 sku' }, 400)

  const start = Date.now()
  try {
    const creds = await getYxcappCredentials(c.env.DB, c.get('accountId'))
    if (!creds.cookie) {
      return c.json({ error: '请先在凭证设置中配置 yxcapp 凭证' }, 400)
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 10000)
    const resp = await fetch(LABEL_API, {
      method: 'POST',
      headers: buildYxcappHeaders(creds.cookie),
      body: JSON.stringify({ code: sku }),
      signal: controller.signal,
    })
    clearTimeout(timer)

    const text = await resp.text()
    let json: unknown = null
    try { json = JSON.parse(text) } catch { /* 非 JSON 响应 */ }

    return c.json({
      sku,
      http_status: resp.status,
      duration_ms: Date.now() - start,
      json,
      raw_text_preview: typeof json !== 'object' ? text.slice(0, 500) : undefined,
    })
  } catch (err: any) {
    return c.json({
      sku,
      error: err.message || String(err),
      duration_ms: Date.now() - start,
    })
  }
})

export default labels
