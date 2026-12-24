import { Hono } from 'hono'
import { decodeWxtResponse, postWxt, WXT_KEY, WXT_USER_AGENT } from '../utils/wxt'
import { encrypt } from '../utils/crypto'
import { upstreamFetch, type UpstreamProxyEnv } from '../utils/proxy'
import { buildYxcappHeaders } from '../utils/yxcapp'
import { getYxcappCredentials } from '../utils/credentials'
import type { RouteEnv } from '../utils/account'
import { TRANSFER_DEFAULT_SERVICE_ID, TRANSFER_DEFAULT_TERM, TRANSFER_SERVICE_OPTIONS, TRANSFER_TERM_OPTIONS } from '../../../shared/src/index'
import type { SourceShop, TransferRecord, TransferSourceProduct } from '../../../shared/src/index'

const GXHY_STORE_API = 'https://gxhy1688.com/myStore/myStoreInfoV2.action?marketCode=gz'
const GXHY_LIST_API = 'https://gxhy1688.com/personProduct/getPersonProductByType.action?marketCode=gz'
const GXHY_DETAIL_API = 'https://gxhy1688.com/personProduct/productPrivateDetailsV2.action?pid='
const YXCAPP_LABELS_API = 'https://yxcapp.cn/productType/getUserlabelsWithProduct.action?marketCode=gz'
const YXCAPP_ADD_API = 'https://yxcapp.cn/personProduct/V4/addProduct.action?marketCode=gz'
const YXCAPP_UPLOAD_API = 'https://yxcapp.cn/fileUpload/upload.action'
const YXCAPP_ATTACH_API = 'https://yxcapp.cn/personProduct/addPersonProductsWithLabel.action?marketCode=gz'
const YXCAPP_STATUS_API = 'https://yxcapp.cn/personProduct/updateStatus.action?marketCode=gz'
const YXCAPP_DELETE_API = 'https://yxcapp.cn/personProduct/deleteArray.action?marketCode=gz'

/** yxcapp 明文 JSON 信封 */
interface YxcEnvelope<T = unknown> {
  success: boolean
  code?: string | null
  msg?: string | null
  data?: T | null
}

/** gxhy1688 商品行（vendor 原始形状，仅声明用到的字段） */
interface VendorProductRow {
  code: string
  description?: string
  price?: number | null
  pictureCount?: number
  mediaType?: number
  address?: string
  res?: string
  userCode?: string
  createdTime?: number | null
  pics?: { picList?: string[] } | null
}

/** 列表响应里的店铺标签形状（也是 source_shops.labels_cache 的存储形状） */
interface ShopLabelOption {
  label_id: string
  label_name: string
  label_url: string
  sort: number
}

// 上游 WAF 会按请求频率对生产出口做间歇性降级（列表返回多年前的旧数据，顺序随机且可能混入个别新日期）。
// 检测到降级后进入冷却：窗口内直接报错、不发任何上游请求，避免频繁重试反而把惩罚一直续下去。
// 模块级变量按 worker 实例隔离，窗口短（分钟级），无需跨实例共享。
const UPSTREAM_DEGRADED_COOLDOWN_MS = 5 * 60_000
let upstreamDegradedUntil = 0

/** 店铺信息缓存有效期：窗口内重复浏览跳过店铺信息接口，每次浏览的上游请求从 2 个减到 1 个 */
const SHOP_INFO_TTL_MS = 7 * 24 * 60 * 60_000

/** 列表过期阈值：超过半数商品早于该时限即视为上游降级。WAF 惩罚池是多年前的旧数据，
 *  真实店铺的合理停滞期极少超过一年，取一年给两侧都留足余量（滚动阈值，明年自动适用） */
const STALE_LIST_THRESHOLD_MS = 365 * 24 * 60 * 60_000

/** 把 "YYYY-MM-DD HH:MM:SS"（SQLite UTC）解析为时间戳，非法返回 NaN */
function parseSqliteDatetime(value: string | null | undefined): number {
  if (!value) return NaN
  return new Date(value.replace(' ', 'T') + 'Z').getTime()
}

/** 源站列表/详情的 createdTime 比真实时间多 200 年（实测 2026-11-30 返回 2226-11-30）；2100 年后的减回，兼容上游修复 */
function normalizeCreatedTime(ts: number | null | undefined): number | null {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return null
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return null
  if (d.getUTCFullYear() >= 2100) d.setUTCFullYear(d.getUTCFullYear() - 200)
  return d.getTime()
}

/** 源站描述中的换行是字面 \n/\r/\t（非真实控制符），与源站页面一致替换为空格 */
function normalizeDescription(desc: string | null | undefined): string {
  return (desc || '').replace(/\\n/g, ' ').replace(/\\r/g, ' ').replace(/\\t/g, ' ')
}

interface TransferRecordRow {
  id: number
  source_code: string
  source_uid: string
  new_pid: string
  new_code: string
  price: number
  labels: string
  status: string
  error: string | null
  created_at: string
  updated_at: string
}

const transfer = new Hono<RouteEnv>()

/** 源商品行 → 统一形状（附本地搬运标记） */
async function mapSourceItem(db: D1Database, accountId: string, row: VendorProductRow): Promise<TransferSourceProduct> {
  const rec = await db.prepare('SELECT status FROM transfer_records WHERE account_id = ? AND source_code = ?')
    .bind(accountId, row.code).first<{ status: string }>()
  return {
    code: row.code,
    description: normalizeDescription(row.description),
    price: row.price ?? null,
    picture_count: row.pictureCount || 0,
    media_type: row.mediaType || 0,
    is_video: row.mediaType === 1,
    pics: row.pics?.picList || [],
    created_time: normalizeCreatedTime(row.createdTime),
    source_uid: row.userCode || '',
    transferred: rec?.status === 'success',
  }
}

function toRecord(row: TransferRecordRow): TransferRecord {
  return { ...row, labels: JSON.parse(row.labels || '[]') }
}

/** 拉源商品详情（GET + wxt 密文响应；带 UA，无 UA 会被 gxhy1688 打 500；经中转时走中转） */
async function fetchSourceDetail(code: string, env?: UpstreamProxyEnv): Promise<VendorProductRow> {
  const resp = await upstreamFetch(GXHY_DETAIL_API + code, { headers: { 'User-Agent': WXT_USER_AGENT } }, env || {})
  const envelope = await decodeWxtResponse<{ product: VendorProductRow }>(resp)
  if (!envelope.success || !envelope.data?.product) {
    throw new Error(envelope.msg || '源商品不存在')
  }
  return envelope.data.product
}

/** yxcapp 明文 JSON POST */
async function postYxc<T = unknown>(url: string, body: unknown, headers: Record<string, string>): Promise<YxcEnvelope<T>> {
  const resp = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
  return await resp.json<YxcEnvelope<T>>()
}

// 历史店铺列表（含搬运成功数）
transfer.get('/shops', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const result = await db.prepare(
    `SELECT s.uid, s.name, s.icon_url, s.last_used_at,
       (SELECT COUNT(*) FROM transfer_records r WHERE r.account_id = ? AND r.source_uid = s.uid AND r.status = 'success') AS transfer_count
     FROM source_shops s
     WHERE s.account_id = ?
     ORDER BY s.last_used_at DESC`
  ).bind(accountId, accountId).all<SourceShop>()
  return c.json({ shops: result.results })
})

// 忘记店铺（不动搬运记录）
transfer.delete('/shops/:uid', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  await db.prepare('DELETE FROM source_shops WHERE account_id = ? AND uid = ?').bind(accountId, c.req.param('uid')).run()
  return c.json({ message: '已删除' })
})

// 源店铺商品列表（店铺信息 + 商品代理，店铺首次浏览即入库）
transfer.get('/source/list', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const uid = c.req.query('uid') || ''
  if (!uid) return c.json({ error: '请提供店铺 uid' }, 400)

  const page = Math.max(parseInt(c.req.query('page') || '1', 10) || 1, 1)
  const pageSize = Math.min(Math.max(parseInt(c.req.query('page_size') || '50', 10) || 50, 1), 50)
  const keyword = c.req.query('keyword') || ''
  const label = c.req.query('label') || ''

  // 降级冷却中：直接报错，不打上游（防频繁重试把上游惩罚窗口一直续下去）
  if (Date.now() < upstreamDegradedUntil) {
    return c.json({ error: '上游仍在限流冷却中，请稍后再刷新' }, 503)
  }

  try {
    // 店铺信息：近期抓过直接用缓存（把每次浏览的上游请求从 2 个减到 1 个）
    const cached = await db.prepare(
      'SELECT name, icon_url, labels_cache, info_fetched_at FROM source_shops WHERE account_id = ? AND uid = ?'
    ).bind(accountId, uid).first<{ name: string; icon_url: string; labels_cache: string; info_fetched_at: string | null }>()
    const cachedAt = parseSqliteDatetime(cached?.info_fetched_at)
    let name: string
    let iconUrl: string
    let shopLabels: ShopLabelOption[]
    if (cached && Date.now() - cachedAt < SHOP_INFO_TTL_MS) {
      name = cached.name
      iconUrl = cached.icon_url
      shopLabels = JSON.parse(cached.labels_cache || '[]')
      await db.prepare("UPDATE source_shops SET last_used_at = datetime('now') WHERE account_id = ? AND uid = ?")
        .bind(accountId, uid).run()
    } else {
      // 手动解密以区分「店铺不存在」与网络错误
      const storeResp = await upstreamFetch(GXHY_STORE_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/wxt;charset=UTF-8', 'User-Agent': WXT_USER_AGENT },
        body: encrypt({ userName: uid }, WXT_KEY),
      }, c.env)
      const storeEnv = await decodeWxtResponse<{ user: { nickName?: string; iconUrl?: string }; userLabel?: { label_id: string; label_name: string; label_url?: string; sort?: number }[] }>(storeResp)
      if (!storeEnv.success || !storeEnv.data?.user) {
        return c.json({ error: storeEnv.msg || '店铺不存在' }, 400)
      }
      name = storeEnv.data.user.nickName || uid
      iconUrl = storeEnv.data.user.iconUrl || ''
      shopLabels = (storeEnv.data.userLabel || []).map(({ label_id, label_name, label_url, sort }) => ({
        label_id, label_name, label_url: label_url || '', sort: sort || 0,
      }))
      await db.prepare(
        `INSERT INTO source_shops (account_id, uid, name, icon_url, labels_cache, info_fetched_at)
         VALUES (?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(account_id, uid) DO UPDATE SET
           name = excluded.name, icon_url = excluded.icon_url,
           labels_cache = excluded.labels_cache, info_fetched_at = datetime('now'), last_used_at = datetime('now')`
      ).bind(accountId, uid, name, iconUrl, JSON.stringify(shopLabels)).run()
    }

    // type 语义对齐源站：关键词搜索=4（否则 keyWord 被忽略）、标签过滤=1（传 label_id）、默认=0
    const listEnv = await postWxt<VendorProductRow[]>(GXHY_LIST_API, {
      keyWord: keyword, pageIndex: page - 1, pageSize, uid,
      labels: label ? [label] : [], type: keyword ? 4 : label ? 1 : 0, returnCount: 1,
    }, c.env)
    const rows = listEnv.data || []

    // 降级判定以时间为准（惩罚池每次返回的旧数据不同，顺序随机，且可能混入个别新日期）：
    // 超过半数条目的时间早于阈值 = 上游在打发旧数据。不能用单条最新时间，否则会被混入的新日期骗过。
    const times = rows.map((r) => normalizeCreatedTime(r.createdTime)).filter((t): t is number => t !== null)
    const recent = times.filter((t) => Date.now() - t <= STALE_LIST_THRESHOLD_MS).length
    const stale = times.length > 0 && recent * 2 < times.length
    if (stale) {
      upstreamDegradedUntil = Date.now() + UPSTREAM_DEGRADED_COOLDOWN_MS
      return c.json({ error: '上游暂时限流，返回了过期旧数据；已进入约 5 分钟冷却，请稍后刷新重试' }, 503)
    }

    const items = await Promise.all(rows.map((row) => mapSourceItem(db, accountId, row)))

    return c.json({
      shop: { uid, name, icon_url: iconUrl, labels: shopLabels },
      items,
      has_more: rows.length === pageSize,
    })
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '上游接口请求失败' }, 502)
  }
})

// 源商品详情（搬运弹窗预览用）
transfer.get('/source/detail', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const code = c.req.query('code') || ''
  if (!code) return c.json({ error: '请提供商品 code' }, 400)

  try {
    const product = await fetchSourceDetail(code, c.env)
    return c.json({ product: await mapSourceItem(db, accountId, product) })
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '上游接口请求失败' }, 502)
  }
})

// 自己账号标签（代查 yxcapp）
transfer.get('/labels', async (c) => {
  const creds = await getYxcappCredentials(c.env.DB, c.get('accountId'))
  if (!creds.holder || !creds.cookie) {
    return c.json({ error: '请先在凭证设置中配置 yxcapp 凭证' }, 400)
  }
  const resp = await fetch(YXCAPP_LABELS_API, {
    method: 'POST',
    headers: buildYxcappHeaders(creds.cookie),
    body: JSON.stringify({ uid: creds.holder }),
  })
  const json = await resp.json<YxcEnvelope<{ label_id: string; label_name: string; sort: number }[]>>()
  if (!json.success || !json.data) {
    return c.json({ error: json.msg || '标签获取失败' }, 502)
  }
  return c.json({
    labels: json.data.map(({ label_id, label_name, sort }) => ({ label_id, label_name, sort })),
  })
})

// 单件搬运：建品 → 逐图上传 → 挂标签 → 上架；失败自动清理半成品
transfer.post('/', async (c) => {
  const db = c.env.DB
  const accountId = c.get('accountId')
  const body = await c.req.json<{
    source_uid: string
    source_code: string
    price: number
    labels?: string[]
    description?: string
    force?: boolean
    /** 发货时效（term）/ 售后服务（serviceId），缺省 24小时内发货 + 7天可退换 */
    term?: number
    service_id?: string
  }>()

  if (!body.source_code) return c.json({ error: '请提供 source_code' }, 400)
  if (!body.source_uid) return c.json({ error: '请提供 source_uid' }, 400)
  if (typeof body.price !== 'number' || body.price <= 0) return c.json({ error: '价格必须为正数' }, 400)
  const labels = Array.isArray(body.labels) ? body.labels : []
  const term = body.term ?? TRANSFER_DEFAULT_TERM
  const serviceId = body.service_id ?? TRANSFER_DEFAULT_SERVICE_ID
  if (!TRANSFER_TERM_OPTIONS.some((o) => o.value === term)) return c.json({ error: `term 不合法：${String(body.term)}` }, 400)
  if (!TRANSFER_SERVICE_OPTIONS.some((o) => o.value === serviceId)) return c.json({ error: `service_id 不合法：${serviceId}` }, 400)

  const creds = await getYxcappCredentials(db, accountId)
  if (!creds.cookie) {
    return c.json({ error: '请先在凭证设置中配置 yxcapp 凭证' }, 400)
  }
  const yxcHeaders = buildYxcappHeaders(creds.cookie)

  // 去重：已有成功记录且未强制 → 409
  const existing = await db.prepare('SELECT * FROM transfer_records WHERE account_id = ? AND source_code = ?')
    .bind(accountId, body.source_code).first<TransferRecordRow>()
  if (existing && existing.status === 'success' && !body.force) {
    return c.json({
      error: `该商品已搬运过（新编码 ${existing.new_code}），强制重搬请传 force`,
      record: toRecord(existing),
    }, 409)
  }

  let detail: VendorProductRow
  try {
    detail = await fetchSourceDetail(body.source_code, c.env)
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '源商品详情获取失败' }, 502)
  }

  // 视频与张数限制（不建记录）
  if (detail.mediaType === 1) return c.json({ error: '暂不支持视频商品' }, 400)
  const pics = detail.pics?.picList || []
  const pictureCount = Math.max(detail.pictureCount || 0, pics.length)
  if (pictureCount > 9) return c.json({ error: '图片数量超过 9 张上限' }, 400)

  // 建待处理记录（重搬复用同一行覆盖）
  await db.prepare(
    `INSERT INTO transfer_records (account_id, source_code, source_uid, price, labels, status)
     VALUES (?, ?, ?, ?, ?, 'pending')
     ON CONFLICT(account_id, source_code) DO UPDATE SET
       source_uid = excluded.source_uid, price = excluded.price, labels = excluded.labels,
       status = 'pending', error = NULL, new_pid = '', new_code = '', updated_at = datetime('now')`
  ).bind(accountId, body.source_code, body.source_uid, body.price, JSON.stringify(labels)).run()

  const finish = async (status: string, patch: { new_pid?: string; new_code?: string; error?: string }) => {
    await db.prepare(
      `UPDATE transfer_records SET status = ?, new_pid = ?, new_code = ?, error = ?, updated_at = datetime('now')
       WHERE account_id = ? AND source_code = ?`
    ).bind(status, patch.new_pid || '', patch.new_code || '', patch.error ?? null, accountId, body.source_code).run()
    return db.prepare('SELECT * FROM transfer_records WHERE account_id = ? AND source_code = ?')
      .bind(accountId, body.source_code).first<TransferRecordRow>()
  }

  let pid = ''
  try {
    // 1. 建品（价格必须走 gVos，顶层 price 不落库）
    const add = await postYxc<{ pid: string; code: string; productCode: string }>(YXCAPP_ADD_API, {
      categoryId: '0',
      crowdId: '0',
      description: body.description ?? detail.description ?? '',
      feeShopping: '1',
      gVos: [{ specName: '默认规格', specGoodsPrice: body.price, specGoodsStorage: 99 }],
      labels: [],
      mediaType: '0',
      pictureCount: String(pictureCount),
      price: String(body.price),
      res: detail.res || '300x205',
      serviceId,
      state: '1',
      term,
      tid: '',
      address: detail.address || '',
    }, yxcHeaders)
    if (!add.success || !add.data?.pid) {
      throw new Error(add.msg || '创建商品失败')
    }
    pid = add.data.pid
    const authorizedCode = btoa(add.data.code)

    // 2. 逐图下载 + 上传
    for (let i = 0; i < pics.length; i++) {
      const imgResp = await fetch(pics[i])
      if (!imgResp.ok) throw new Error(`第 ${i} 张图片下载失败（HTTP ${imgResp.status}）`)
      const bytes = await imgResp.arrayBuffer()
      const fd = new FormData()
      fd.append('file', new Blob([bytes], { type: 'image/jpeg' }), `${i}.jpg`)
      fd.append('name', `${i}.jpg`)
      fd.append('pid', pid)
      fd.append('authorizedCode', authorizedCode)
      fd.append('pc_private_product_flag', 'true')
      const up = await fetch(YXCAPP_UPLOAD_API, { method: 'POST', headers: { Cookie: creds.cookie }, body: fd })
        .then((r) => r.json<YxcEnvelope>())
      if (!up.success) throw new Error(up.msg || `第 ${i} 张图片上传失败`)
    }

    // 3. 挂标签（addProduct 的 labels 参数无效，必须走专用端点）
    if (labels.length > 0) {
      const attach = await postYxc(YXCAPP_ATTACH_API, { label: labels, product: [pid] }, yxcHeaders)
      if (!attach.success) throw new Error(attach.msg || '挂标签失败')
    }

    // 4. 上架（不调则商品不可见）
    const status = await postYxc(YXCAPP_STATUS_API, { id: pid, status: '1' }, yxcHeaders)
    if (!status.success) throw new Error(status.msg || '上架失败')

    const row = await finish('success', { new_pid: pid, new_code: add.data.productCode })
    return c.json({ record: toRecord(row!), product: { pid, code: add.data.productCode } })
  } catch (err) {
    const message = err instanceof Error ? err.message : '搬运失败'
    // 已建品 → 删半成品；未建品（addProduct 失败）→ 无需清理
    if (pid) {
      try {
        await postYxc(YXCAPP_DELETE_API, [pid], yxcHeaders)
      } catch { /* 清理尽力而为，不掩盖原始错误 */ }
    }
    const row = await finish('failed_cleaned', { error: message })
    return c.json({ error: message, cleanup: pid ? 'cleaned' : 'none', record: toRecord(row!) }, 502)
  }
})

export default transfer
