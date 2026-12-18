import { buildYxcappHeaders } from './yxcapp'
import { getYxcappCredentials } from './credentials'

export const LABEL_API = 'https://yxcapp.cn/personProduct/findLabelByCode.action'

interface LabelResult {
  id: string
  uid: string | null
  label_name: string
  label_url: string | null
  sort: number
  productCount: number
}

/**
 * 为单个商品同步 label：调用外部 API 获取 label，写入 product_labels + product_label_relations。
 * 如果商品已有 label 关联则跳过（避免重复请求外部 API）。
 */
export async function syncProductLabel(
  db: D1Database,
  accountId: string,
  productId: string,
  sku: string,
  creds?: { cookie: string },
): Promise<void> {
  if (!sku) return

  // 已有真实 label 关联（排除哨兵）则跳过
  const existing = await db
    .prepare("SELECT id FROM product_label_relations WHERE account_id = ? AND product_id = ? AND label_id != '__NONE__' LIMIT 1")
    .bind(accountId, productId)
    .first()
  if (existing) return

  // 有哨兵记录且未超过 1 天 → 跳过，不重复查询
  const sentinel = await db
    .prepare("SELECT created_at FROM product_label_relations WHERE account_id = ? AND product_id = ? AND label_id = '__NONE__' LIMIT 1")
    .bind(accountId, productId)
    .first<{ created_at: string }>()
  if (sentinel) {
    const age = Date.now() - new Date(sentinel.created_at + 'Z').getTime()
    if (age < 86400000) return
    // 超过 1 天，清除哨兵重新查询
    await db.prepare("DELETE FROM product_label_relations WHERE account_id = ? AND product_id = ? AND label_id = '__NONE__'")
      .bind(accountId, productId).run()
  }

  // 调用外部 API（5 秒超时）
  let labels: LabelResult[]
  try {
    const yxcCreds = creds ?? await getYxcappCredentials(db, accountId)
    if (!yxcCreds.cookie) return
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5000)
    const resp = await fetch(LABEL_API, {
      method: 'POST',
      headers: buildYxcappHeaders(yxcCreds.cookie),
      body: JSON.stringify({ code: sku }),
      signal: controller.signal,
    })
    clearTimeout(timer)
    const json = await resp.json<{ data: LabelResult[]; success: boolean }>()
    if (!json?.success || !json.data?.length) {
      // 外部确认无 label，标记哨兵记录避免重复查询
      await db.prepare(
        "INSERT OR IGNORE INTO product_labels (account_id, label_id, label_name) VALUES (?, '__NONE__', '')"
      ).bind(accountId).run()
      await db.prepare(
        "INSERT OR IGNORE INTO product_label_relations (id, account_id, product_id, label_id) VALUES (?, ?, ?, '__NONE__')"
      ).bind(crypto.randomUUID(), accountId, productId).run()
      return
    }
    labels = json.data
  } catch {
    return
  }

  for (const label of labels) {
    if (!label.id) continue

    // Upsert label 定义
    await db.prepare(
      `INSERT INTO product_labels (account_id, label_id, label_name, sort, uid, product_count)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(account_id, label_id) DO UPDATE SET label_name = ?, sort = ?, product_count = ?, updated_at = datetime('now')`
    ).bind(
      accountId, label.id, label.label_name, label.sort || 0, label.uid || '', label.productCount || 0,
      label.label_name, label.sort || 0, label.productCount || 0,
    ).run()

    // 插入关联（忽略重复）
    await db.prepare(
      'INSERT OR IGNORE INTO product_label_relations (id, account_id, product_id, label_id) VALUES (?, ?, ?, ?)'
    ).bind(crypto.randomUUID(), accountId, productId, label.id).run()
  }
}
