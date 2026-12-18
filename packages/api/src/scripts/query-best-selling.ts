import CryptoJS from 'crypto-js'

export interface AliyizhanCredentials {
  cookie: string
  equipUuid: string
}

const BASE_HEADERS: Record<string, string> = {
  'user-agent':
    'Mozilla/5.0 (Linux; Android 12; ANA-AN00 Build/HUAWEIANA-AN00; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/99.0.4844.88 Mobile Safari/537.36 okhttp gxhy/3.2.8',
  'content-type': 'application/json; charset=UTF-8',
  accept: 'application/json, text/plain, */*',
}

function headersFor(creds: AliyizhanCredentials): Record<string, string> {
  return { ...BASE_HEADERS, cookie: creds.cookie }
}

function withEquip(base: string, creds: AliyizhanCredentials): string {
  return `${base}${base.includes('?') ? '&' : '?'}equipUUID=${encodeURIComponent(creds.equipUuid)}`
}

const DEFAULT_KEY = 'wxtdefgabcdawn12'

function decrypt(cipherText: string): Record<string, unknown> {
  const keyBytes = CryptoJS.enc.Utf8.parse(DEFAULT_KEY)
  const decrypted = CryptoJS.AES.decrypt(cipherText, keyBytes, {
    mode: CryptoJS.mode.ECB,
    padding: CryptoJS.pad.Pkcs7,
  })
  return JSON.parse(CryptoJS.enc.Utf8.stringify(decrypted).toString())
}

export interface QueryParams {
  pageIndex: number
  searchType?: number
  searchDay?: number
  pageSize?: number
}

export async function queryBestSelling(params: QueryParams, creds: AliyizhanCredentials) {
  const body = {
    pageIndex: params.pageIndex,
    searchType: params.searchType ?? 1,
    searchDay: params.searchDay ?? 1,
    pageSize: params.pageSize ?? 30,
  }

  const resp = await fetch(
    withEquip('https://gz.aliyizhan.com/visitor/queryBestSellingByConditionV2.action?marketCode=gz', creds),
    {
      method: 'POST',
      headers: headersFor(creds),
      body: JSON.stringify(body),
    },
  )

  const text = await resp.text()

  try {
    return JSON.parse(text)
  } catch {
    return decrypt(text)
  }
}

// --- 查询商品访客列表 ---
export interface VisitorQueryParams {
  /** 商品 code (sku) */
  visitorValue: string
  /** 搜索天数偏移，1=昨天 */
  searchDay?: number
  /** 搜索类型，固定 1 */
  searchType?: number
}

export async function queryProductVisitors(params: VisitorQueryParams, creds: AliyizhanCredentials) {
  const body = {
    pager: { pageIndex: 0 },
    searchType: params.searchType ?? 1,
    searchDay: params.searchDay ?? 1,
    visitorValue: params.visitorValue,
  }

  const resp = await fetch(
    withEquip('https://gz.aliyizhan.com/visitor/queryProductVisitorList.action', creds),
    {
      method: 'POST',
      headers: headersFor(creds),
      body: JSON.stringify(body),
    },
  )

  const text = await resp.text()

  try {
    return JSON.parse(text)
  } catch {
    return decrypt(text)
  }
}

// --- 通用请求函数 ---
async function postAndDecode(url: string, body: unknown, creds: AliyizhanCredentials) {
  const resp = await fetch(url, {
    method: 'POST',
    headers: headersFor(creds),
    body: JSON.stringify(body),
  })

  const text = await resp.text()

  try {
    return JSON.parse(text)
  } catch {
    return decrypt(text)
  }
}

// --- 查询昨日店铺所有访客列表 ---
export async function queryCustomerViewByCondition(params: {
  pageIndex: number
  searchType?: number
  searchDay?: number
  pageSize?: number
}, creds: AliyizhanCredentials) {
  return postAndDecode(
    withEquip('https://gz.aliyizhan.com/visitor/queryCustomerViewByConditionV2.action?marketCode=gz', creds),
    {
      pageIndex: params.pageIndex,
      searchType: params.searchType ?? 1,
      searchDay: params.searchDay ?? 1,
      pageSize: params.pageSize ?? 30,
    },
    creds,
  )
}

// --- 查询单个访客浏览的商品列表 ---
export async function queryVisitorRecordByUid(params: {
  visitorUid: string
  searchDay?: number
  searchType?: number
  pageIndex?: number
}, creds: AliyizhanCredentials) {
  return postAndDecode(
    withEquip('https://gz.aliyizhan.com/visitor/queryVisitorRecordByUidV2.action?marketCode=gz', creds),
    {
      pageIndex: params.pageIndex ?? 0,
      searchType: params.searchType ?? 1,
      visitorUid: params.visitorUid,
      searchDay: params.searchDay ?? 1,
    },
    creds,
  )
}

// --- 查询商品详情（获取价格） ---
export async function queryProductDetail(pid: string, creds: AliyizhanCredentials) {
  const url = `${withEquip('https://gz.aliyizhan.com/personProduct/productPrivateDetailsV2.action?marketCode=gz', creds)}&pid=${encodeURIComponent(pid)}`
  const resp = await fetch(url, { method: 'GET', headers: headersFor(creds) })
  const text = await resp.text()

  // 响应可能是明文 JSON 或加密的，先尝试 JSON 解析，失败则解密
  try {
    return JSON.parse(text)
  } catch {
    return decrypt(text)
  }
}
