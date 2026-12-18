import CryptoJS from 'crypto-js'
import type { Shop, Product, ProductNote, DashboardData, ExternalProduct, ExternalData, Visitor, ProductLabel, LabelProductStat, LabelSalesItem, LabelSalesProduct, LabelTrendItem, LabelTxTrendItem, PriceCompareResult, DailyProductsResult, SourceShop, TransferSourceProduct, TransferShopLabel, TransferLabel, TransferResult } from '@statistic/shared'

const API_BASE = import.meta.env.VITE_API_BASE || '/api'
const ENCRYPT_KEY = 'wxtdefgabcdawn12'

// 全局导航回调，用于处理 401 跳转
let navigateToLogin: (() => void) | null = null

export function setNavigateToLogin(fn: () => void) {
  navigateToLogin = fn
}

// --- AES-128-ECB decrypt (crypto-js, works in browser) ---

function aesDecrypt(base64Str: string, keyStr: string): string {
  const key = CryptoJS.enc.Utf8.parse(keyStr)
  const decrypted = CryptoJS.AES.decrypt(base64Str, key, {
    mode: CryptoJS.mode.ECB,
    padding: CryptoJS.pad.Pkcs7,
  })
  return decrypted.toString(CryptoJS.enc.Utf8)
}

export function decryptData(encryptedBase64: string): { vroList: ExternalProduct[]; totalVisitors: number; raw: ExternalData } {
  const raw = aesDecrypt(encryptedBase64, ENCRYPT_KEY)
  const parsed: ExternalData = JSON.parse(raw)

  if (!parsed.success || !parsed.data?.vroList?.length) {
    throw new Error('数据格式异常：success 不为 true 或 vroList 为空')
  }

  const totalVisitors = parsed.data.vroList.reduce((sum, item) => sum + (item.productVisitorNum || 0), 0)
  return { vroList: parsed.data.vroList, totalVisitors, raw: parsed }
}

export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const token = localStorage.getItem('token')
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options?.headers as Record<string, string> || {}),
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers })

  // 滑动续期：后端在 token 剩余有效期不足一半时下发新 token
  const renewedToken = res.headers.get('X-Renewed-Token')
  if (renewedToken) {
    localStorage.setItem('token', renewedToken)
  }

  if (res.status === 401) {
    localStorage.removeItem('token')
    // 使用全局导航回调而不是 window.location.href
    if (navigateToLogin) {
      navigateToLogin()
    } else {
      // fallback 到 window.location（在开发环境可能不可靠）
      window.location.href = '/login'
    }
    throw new Error('登录已过期')
  }

  const data = await res.json()
  if (!res.ok) {
    // 挂上 HTTP 状态码，调用方据此分支（如 409 已搬运 → 提示强制重搬）
    throw Object.assign(new Error(data.error || '请求失败'), { status: res.status })
  }
  return data as T
}

// --- 接口返回类型（与后端 stats 路由返回结构对齐）---
export interface ProductRankingItem {
  id: string
  name: string
  image_url: string
  sku: string
  price: string
  description: string
  total_views: number
  total_viewers: number
  total_tx_count: number
  latest_note_content?: string | null
  latest_note_at?: string | null
}

interface TrendResult {
  shopTrend: { date: string; visitor_count: number; shop_name: string }[]
  productTrend: { date: string; view_count: number; viewer_count: number; product_name: string; description: string; image_url: string }[]
}

interface TopProduct {
  id: string
  name: string
  image_url: string
  sku: string
  price: string
  description: string
  total_views: number
  total_viewers: number
}

export interface Transaction {
  id: string
  product_id: string
  shop_id: string
  price: string
  quantity: number
  date: string
  note: string
  purchase_price: string
  created_at: string
  product_name: string
  image_url: string
  sku: string
  description: string
  shop_name: string
  refund_quantity: number
  refund_count: number
}

interface TransactionInput {
  id: string
  product_id: string
  shop_id: string
  price: string
  quantity: number
  date: string
  note: string
  purchase_price: string
}

interface Refund {
  id: string
  transaction_id: string
  price: string
  quantity: number
  date: string
  note: string
  created_at: string
  product_name: string
  image_url: string
  sku: string
  tx_price: string
  tx_quantity: number
  tx_date: string
}

interface RefundInput {
  id: string
  transaction_id: string
  price: string
  quantity: number
  date: string
  note: string
}

export interface AuthUser {
  id: string
  username: string
  account_id: string
  is_super_admin: boolean
}

export interface AuthAccount {
  id: string
  name: string
  disabled?: boolean
}

export interface MeResponse {
  user: AuthUser
  account: AuthAccount
}

export interface AccountListItem {
  id: string
  name: string
  disabled: number
  created_at: string
  updated_at: string
  username: string | null
  is_super_admin: number | null
}

export interface Credentials {
  yxcapp_holder: string
  yxcapp_cookie: string
  aliyizhan_cookie: string
  aliyizhan_equip_uuid: string
}

export const api = {
  // Auth
  checkSetup: () => request<{ hasAdmin: boolean }>('/auth/check'),
  setup: (username: string, password: string) =>
    request<{ message: string }>('/auth/setup', { method: 'POST', body: JSON.stringify({ username, password }) }),
  login: (username: string, password: string) =>
    request<{ token: string; user: AuthUser; account: AuthAccount }>('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  getMe: () => request<MeResponse>('/auth/me'),

  // Accounts（超级管理员）
  getAccounts: () => request<AccountListItem[]>('/accounts'),
  createAccount: (data: { name: string; username: string; password: string }) =>
    request<{ id: string; name: string; username: string }>('/accounts', { method: 'POST', body: JSON.stringify(data) }),
  updateAccount: (id: string, name: string) =>
    request<{ message: string }>(`/accounts/${id}`, { method: 'PUT', body: JSON.stringify({ name }) }),
  resetAccountPassword: (id: string, password: string) =>
    request<{ message: string }>(`/accounts/${id}/reset-password`, { method: 'POST', body: JSON.stringify({ password }) }),
  toggleAccountDisabled: (id: string) =>
    request<{ disabled: boolean }>(`/accounts/${id}/toggle-disabled`, { method: 'POST', body: JSON.stringify({}) }),

  // 第三方凭证设置（当前账号）
  getCredentials: () => request<Credentials>('/settings/credentials'),
  saveCredentials: (data: Credentials) =>
    request<{ message: string }>('/settings/credentials', { method: 'PUT', body: JSON.stringify(data) }),

  // Shops
  getShops: () => request<Shop[]>('/shops'),
  createShop: (name: string, platform: string) =>
    request<Shop>('/shops', { method: 'POST', body: JSON.stringify({ name, platform }) }),
  updateShop: (id: string, name: string, platform: string) =>
    request<{ message: string }>(`/shops/${id}`, { method: 'PUT', body: JSON.stringify({ name, platform }) }),
  deleteShop: (id: string) =>
    request<{ message: string }>(`/shops/${id}`, { method: 'DELETE' }),

  // Products
  getProducts: (shopId?: string, page?: number, pageSize?: number, date?: string, search?: string, sortBy?: string, sortOrder?: string, labelId?: string, noLabel?: boolean) =>
    request<{ items: Product[]; total: number; page: number; page_size: number }>(`/products?${shopId ? `shop_id=${shopId}&` : ''}page=${page || 1}&page_size=${pageSize || 30}${date ? `&date=${date}` : ''}${search ? `&search=${encodeURIComponent(search)}` : ''}${sortBy ? `&sort_by=${sortBy}` : ''}${sortOrder ? `&sort_order=${sortOrder}` : ''}${labelId ? `&label_id=${labelId}` : ''}${noLabel ? `&no_label=1` : ''}`),
  createProduct: (data: { shop_id: string; name: string; image_url?: string; description?: string; sku?: string; price?: string }) =>
    request<Product>('/products', { method: 'POST', body: JSON.stringify(data) }),
  updateProduct: (id: string, data: { name: string; image_url?: string; description?: string; sku?: string; price?: string }) =>
    request<{ message: string }>(`/products/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteProduct: (id: string) =>
    request<{ message: string }>(`/products/${id}`, { method: 'DELETE' }),
  refreshProducts: (productIds: string[]) =>
    request<{ success: boolean; count: number; refreshed_at: string }>('/products/refresh', { method: 'POST', body: JSON.stringify({ product_ids: productIds }) }),
  importDailyProducts: (params?: { label_id?: string; keyword?: string; date?: string; page?: number; page_size?: number; shop_id?: string }) =>
    request<DailyProductsResult>('/products/daily', { method: 'POST', body: JSON.stringify(params || {}) }),

  // Product notes（商品备注）
  getProductNotes: (productId: string) =>
    request<ProductNote[]>(`/products/${productId}/notes`),
  addProductNote: (productId: string, content: string) =>
    request<ProductNote>(`/products/${productId}/notes`, { method: 'POST', body: JSON.stringify({ content }) }),
  deleteProductNote: (productId: string, noteId: string) =>
    request<{ message: string }>(`/products/${productId}/notes/${noteId}`, { method: 'DELETE' }),

  // Stats
  getDashboard: (shopId?: string) =>
    request<DashboardData>(`/stats/dashboard${shopId ? `?shop_id=${shopId}` : ''}`),
  getTrend: (start: string, end: string, shopId?: string) =>
    request<TrendResult>(`/stats/trend?start=${start}&end=${end}${shopId ? `&shop_id=${shopId}` : ''}`),
  getTopProducts: (start: string, end: string, shopId?: string) =>
    request<TopProduct[]>(`/stats/top-products?start=${start}&end=${end}${shopId ? `&shop_id=${shopId}` : ''}`),
  getProductRanking: (
    start?: string, end?: string, shopId?: string, labelId?: string,
    page?: number, limit?: number, search?: string, sortBy?: string, sortOrder?: string,
  ) =>
    request<{ items: ProductRankingItem[]; total: number; page: number; limit: number }>(
      `/stats/product-ranking?${[
        start && `start=${start}`,
        end && `end=${end}`,
        shopId && `shop_id=${shopId}`,
        labelId && `label_id=${labelId}`,
        `page=${page || 1}`,
        `limit=${limit || 20}`,
        search && `search=${encodeURIComponent(search)}`,
        sortBy && `sort_by=${sortBy}`,
        sortOrder && `sort_order=${sortOrder}`,
      ].filter(Boolean).join('&')}`,
    ),
  importData: (data: ExternalData, shopId: string, date: string) =>
    request<{ message: string; imported_products: number; total_visitors: number }>('/stats/import', { method: 'POST', body: JSON.stringify({ data, shop_id: shopId, date }) }),
  getProductStats: (productId: string, start?: string, end?: string) =>
    request<{ product: Product; stats: { date: string; view_count: number; viewer_count: number; tx_count: number }[] }>(`/stats/product/${productId}${start || end ? `?start=${start || ''}&end=${end || ''}` : ''}`),

  // Visitors
  getProductVisitors: (productId: string, date?: string) =>
    request<(Visitor & { date: string })[]>(`/stats/product/${productId}/visitors${date ? `?date=${date}` : ''}`),
  getVisitors: (page?: number, limit?: number, search?: string, date?: string) =>
    request<{ visitors: (Visitor & { visit_count: number })[]; total: number; page: number; limit: number }>(`/stats/visitors?page=${page || 1}&limit=${limit || 30}${search ? `&search=${search}` : ''}${date ? `&date=${date}` : ''}`),
  getVisitorProducts: (visitorId: string) =>
    request<{ id: string; name: string; image_url: string; sku: string; price: string; description: string; date: string; visit_count: number }[]>(`/stats/visitors/${visitorId}/products`),

  // Transactions
  createTransaction: (data: { product_id: string; shop_id: string; price: string; quantity?: number; date: string; note?: string; purchase_price?: string }) =>
    request<TransactionInput>('/stats/transactions', { method: 'POST', body: JSON.stringify(data) }),
  getTransactions: (params?: { shop_id?: string; product_id?: string; start?: string; end?: string; page?: number; limit?: number; search?: string; label_id?: string }) => {
    const q = new URLSearchParams()
    if (params?.shop_id) q.set('shop_id', params.shop_id)
    if (params?.product_id) q.set('product_id', params.product_id)
    if (params?.start) q.set('start', params.start)
    if (params?.end) q.set('end', params.end)
    if (params?.page) q.set('page', String(params.page))
    if (params?.limit) q.set('limit', String(params.limit))
    if (params?.search) q.set('search', params.search)
    if (params?.label_id) q.set('label_id', params.label_id)
    return request<{
      items: Transaction[]
      total: number
      page: number
      limit: number
      summary: {
        total_quantity: number
        total_amount: number
        total_cost: number
        total_refund_amount: number
        total_profit: number
        total_refund_quantity: number
        total_refund_count: number
      }
    }>(`/stats/transactions?${q.toString()}`)
  },
  deleteTransaction: (id: string) =>
    request<{ message: string }>(`/stats/transactions/${id}`, { method: 'DELETE' }),
  updateTransaction: (id: string, data: { price: string; quantity?: number; date: string; note?: string; purchase_price?: string }) =>
    request<{ message: string }>(`/stats/transactions/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  getTransactionTrend: (start: string, end: string, shopId?: string) =>
    request<{ date: string; tx_count: number; tx_amount: number }[]>(`/stats/transactions/trend?start=${start}&end=${end}${shopId ? `&shop_id=${shopId}` : ''}`),
  getDashboardRefunds: (shopId?: string) =>
    request<{ todayRefundCount: number; todayRefundAmount: number; yesterdayRefundCount: number; yesterdayRefundAmount: number }>(`/stats/dashboard-refunds${shopId ? `?shop_id=${shopId}` : ''}`),

  // Refunds
  createRefund: (data: { transaction_id: string; price: string; quantity?: number; date: string; note?: string }) =>
    request<RefundInput>('/stats/refunds', { method: 'POST', body: JSON.stringify(data) }),
  getRefunds: (params?: { start?: string; end?: string; shop_id?: string }) => {
    const q = new URLSearchParams()
    if (params?.start) q.set('start', params.start)
    if (params?.end) q.set('end', params.end)
    if (params?.shop_id) q.set('shop_id', params.shop_id)
    return request<Refund[]>(`/stats/refunds?${q.toString()}`)
  },
  deleteRefund: (id: string) =>
    request<{ message: string }>(`/stats/refunds/${id}`, { method: 'DELETE' }),

  // Labels
  getLabels: () =>
    request<ProductLabel[]>('/labels'),
  importLabels: () =>
    request<{ message: string; imported: number }>('/labels/import', { method: 'POST' }),
  syncProductLabels: (batchSize?: number) =>
    request<{ synced: number; total: number; remaining: number }>(`/labels/sync-products${batchSize ? `?batch_size=${batchSize}` : ''}`, { method: 'POST' }),
  getProductLabels: (productId: string) =>
    request<{ label_id: string; label_name: string }[]>(`/labels/product/${productId}`),
  setProductLabels: (productId: string, labelIds: string[]) =>
    request<{ message: string }>(`/labels/product/${productId}`, { method: 'PUT', body: JSON.stringify({ label_ids: labelIds }) }),
  testLabelSku: (sku: string) =>
    request<unknown>('/labels/test-sku', { method: 'POST', body: JSON.stringify({ sku }) }),

  // Label trend
  getLabelTrend: (labelIds: string[], start: string, end: string, shopId?: string) =>
    request<{ items: LabelTrendItem[] }>(
      `/stats/label-trend?label_ids=${labelIds.join(',')}&start=${start}&end=${end}${shopId ? `&shop_id=${shopId}` : ''}`,
    ),
  getLabelTxTrend: (labelIds: string[], start: string, end: string, shopId?: string) =>
    request<{ items: LabelTxTrendItem[] }>(
      `/stats/label-tx-trend?label_ids=${labelIds.join(',')}&start=${start}&end=${end}${shopId ? `&shop_id=${shopId}` : ''}`,
    ),
  getLabelProducts: (labelId: string, date: string, shopId?: string) =>
    request<{ items: LabelProductStat[] }>(
      `/stats/label-products?label_id=${labelId}&date=${date}${shopId ? `&shop_id=${shopId}` : ''}`,
    ),
  getLabelSales: (start?: string, end?: string, shopId?: string) =>
    request<{ items: LabelSalesItem[] }>(
      `/stats/label-sales?${start ? `start=${start}&` : ''}${end ? `end=${end}&` : ''}${shopId ? `shop_id=${shopId}` : ''}`,
    ),
  getLabelSalesProducts: (labelId: string, start?: string, end?: string, shopId?: string) =>
    request<{ items: LabelSalesProduct[] }>(
      `/stats/label-sales-products?label_id=${labelId}${start ? `&start=${start}` : ''}${end ? `&end=${end}` : ''}${shopId ? `&shop_id=${shopId}` : ''}`,
    ),
  priceCompare: (productId: string) =>
    request<PriceCompareResult>(`/products/${productId}/price-compare`, { method: 'POST' }),
  priceCompareByImage: (imageUrl: string, price: number | null) =>
    request<PriceCompareResult>('/products/price-compare', { method: 'POST', body: JSON.stringify({ image_url: imageUrl, price }) }),
  updateProductPrice: (productId: string, price: number) =>
    request<{ price: number }>(`/products/${productId}/price`, { method: 'POST', body: JSON.stringify({ price }) }),

  // Transfer（搬图）
  getTransferShops: () =>
    request<{ shops: SourceShop[] }>('/transfer/shops'),
  deleteTransferShop: (uid: string) =>
    request<{ message: string }>(`/transfer/shops/${uid}`, { method: 'DELETE' }),
  getTransferSourceList: (uid: string, page?: number, keyword?: string, label?: string) => {
    const q = new URLSearchParams({ uid, page: String(page || 1) })
    if (keyword) q.set('keyword', keyword)
    if (label) q.set('label', label)
    return request<{ shop: { uid: string; name: string; icon_url: string; labels: TransferShopLabel[] }; items: TransferSourceProduct[]; has_more: boolean }>(`/transfer/source/list?${q.toString()}`)
  },
  getTransferLabels: () =>
    request<{ labels: TransferLabel[] }>('/transfer/labels'),
  transferProduct: (data: { source_uid: string; source_code: string; price: number; labels: string[]; description?: string; term?: number; service_id?: string; force?: boolean }) =>
    request<TransferResult>('/transfer', { method: 'POST', body: JSON.stringify(data) }),
}
