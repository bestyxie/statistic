export interface Shop {
  id: string
  name: string
  platform: string
  created_at: string
  updated_at: string
}

export interface Product {
  id: string
  shop_id: string
  shop_name?: string
  name: string
  image_url: string
  description: string
  sku: string
  price: string
  created_at: string
  updated_at: string
  /** 最近一条备注内容（列表接口附带，无则 null） */
  latest_note_content?: string | null
  /** 最近一条备注时间（列表接口附带，无则 null） */
  latest_note_at?: string | null
  /** 列表接口附带的聚合字段 */
  yesterday_visitors?: number
  transaction_count?: number
}

/** 商品备注（一个商品可有多条） */
export interface ProductNote {
  id: string
  product_id: string
  content: string
  created_at: string
}

export interface DailyShopStats {
  id: string
  shop_id: string
  date: string
  visitor_count: number
  created_at: string
}

export interface DailyProductStats {
  id: string
  product_id: string
  shop_id: string
  date: string
  view_count: number
  viewer_count: number
  created_at: string
}

export interface DashboardData {
  today: number
  yesterday: number
  trend: { date: string; visitors: number }[]
  topProducts: TopProduct[]
  todayTxCount: number
  todayTxAmount: number
  yesterdayTxCount: number
  yesterdayTxAmount: number
}

export interface TopProduct {
  name: string
  image_url: string
  sku?: string
  price?: string
  total_views: number
  total_viewers: number
}

/**
 * 外部访客数据（queryProductVisitorList API 返回的单个访客）
 * 主要字段:
 *   id         → 外部系统访客唯一 ID
 *   nickName   → 昵称
 *   iconUrl    → 头像 URL
 *   cityName   → 城市
 *   description → 个人描述
 */
export interface ExternalVisitor {
  id: string
  nickName: string | null
  iconUrl: string | null
  cityName: string | null
  description: string | null
  mobilePhone: string | null
  [key: string]: unknown
}

/**
 * 访客主表（对应 visitors 表，独立存在，不随商品删除）
 *
 * 字段映射（ExternalVisitor → Visitor）:
 *   id                       → ext_visitor_id  （外部访客 ID）
 *   nickName                 → nick_name        （昵称）
 *   iconUrl                  → icon_url         （头像）
 *   cityName                 → city_name        （城市）
 *   description              → description      （个人描述）
 */
export interface Visitor {
  id: string
  ext_visitor_id: string
  nick_name: string
  icon_url: string
  city_name: string
  description: string
  first_seen_at: string
  updated_at: string
}

/** 商品-访客关联记录（对应 product_visitor_relations 表，某访客某天访问了某商品） */
export interface ProductVisitorRelation {
  id: string
  product_id: string
  visitor_id: string
  date: string
  visit_count: number
  created_at: string
}

/** 访客浏览的商品记录（getVisitorProducts API 返回） */
export interface VisitorProduct {
  id: string
  name: string
  image_url: string
  sku: string
  price: string
  description: string
  date: string
  visit_count: number
}

/** 成交记录（对应 transactions 表） */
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
}

/** 退款记录（关联成交记录） */
export interface Refund {
  id: string
  transaction_id: string
  price: string
  quantity: number
  date: string
  note: string
  created_at: string
}

/** 供应商 */
export interface Supplier {
  id: string
  wechat_nickname: string
  wechat_id: string
  remark: string
  created_at: string
  updated_at: string
}

/** 商品-供应商关联（多对多） */
export interface ProductSupplier {
  id: string
  product_id: string
  supplier_id: string
  price: string
  note: string
  created_at: string
  updated_at: string
}

/** 拿货记录（关联供应商商品） */
export interface PurchaseRecord {
  id: string
  supplier_product_id: string
  price: string
  quantity: number
  purchase_date: string
  note: string
  created_at: string
}

/**
 * 外部访客列表数据（queryCustomerViewByConditionV2 返回的单个访客）
 * 主要字段:
 *   uid                → ext_visitor_id  （外部访客 ID）
 *   nick_name          → nick_name        （昵称）
 *   iconUrl            → icon_url         （头像）
 *   productVisitorNum  → 该访客浏览商品总次数
 */
export interface ExternalCustomerVisitor {
  uid: string
  nick_name: string | null
  iconUrl: string | null
  productVisitorNum: number | null
  [key: string]: unknown
}

/**
 * 外部访客浏览商品记录（queryVisitorRecordByUidV2 返回的单条记录）
 * 同一商品出现多次代表该访客多次访问
 * 主要字段:
 *   code        → 商品 SKU
 *   description → 商品描述
 *   picUrl      → 商品图片
 *   pid         → 商品外部 ID
 *   visitorTime → 访问时间戳
 */
export interface ExternalVisitorRecord {
  id: string | null
  code: string
  description: string | null
  picUrl: string | null
  pid: string | null
  visitorValue: string | null
  visitorAction: number | null
  visitorTime: number | null
  pictureCount: number | null
  mediaType: string | null
  [key: string]: unknown
}

/** 外部数据源格式（vroList） */
export interface ExternalData {
  encrypt: boolean
  code: string | null
  msg: string | null
  data: {
    vroList: ExternalProduct[]
  }
  success: boolean
}

export interface ExternalProduct {
  id: string
  code: string
  description: string
  productVisitorNum: number
  pid: string
  picturePath: string
  pictureCount: number
  picUrl: string
}

/** API 通用响应 */
export interface ApiResponse<T = unknown> {
  message?: string
  error?: string
  data?: T
}

/** Label 定义（从 yxcapp.cn 导入） */
export interface ProductLabel {
  label_id: string
  label_name: string
  sort: number
  uid: string
  product_count: number
  created_at: string
  updated_at: string
}

/** Label 每日访客/访问趋势（一条记录 = 某个 label 在某天的聚合） */
export interface LabelTrendItem {
  date: string
  label_id: string
  label_name: string
  visitor_count: number
  view_count: number
}

/** Label 每日成交趋势（一条记录 = 某个 label 在某天的成交聚合） */
export interface LabelTxTrendItem {
  date: string
  label_id: string
  label_name: string
  tx_count: number
  tx_amount: number
}

/** 某 label 在某天按商品拆分的浏览记录（一条记录 = 该 label 下某个商品当天的浏览聚合） */
export interface LabelProductStat {
  id: string
  name: string
  image_url: string
  sku: string
  price: string
  description: string
  shop_id: string
  view_count: number
  visitor_count: number
}

/** 某 label 在指定区间（或全部时间）的销量汇总（一条记录 = 一个 label） */
export interface LabelSalesItem {
  label_id: string
  label_name: string
  tx_quantity: number
}

/** 某 label 在指定区间内按商品拆分的销量（一条记录 = 该 label 下某个商品的销量） */
export interface LabelSalesProduct {
  id: string
  name: string
  image_url: string
  sku: string
  description: string
  tx_quantity: number
}

/** 当日刷新商品列表中的一条上游商品（yxcapp getPersonProductByLabelAndKeyword） */
export interface DailyProduct {
  id: string
  /** 本地商品 ID；该商品未入库（如只浏览过相册页、从未导入统计）时为空字符串 */
  product_id: string
  /** 本地店铺 ID；无 code 时为空字符串 */
  shop_id: string
  code: string
  title: string
  description: string
  price: number | null
  /** 封面图（imageUrls 的第一张，兼容旧数据） */
  imageUrl: string
  /** 上游商品的全部图片（pics.picList），供相册页展示 */
  imageUrls: string[]
  shopCode: string
  createdTime: number | null
}

/** 当日刷新商品列表接口响应 */
export interface DailyProductsResult {
  items: DailyProduct[]
  page: number
  page_size: number
  has_more: boolean
  /** 恒为 0：列表只读不写库，浏览相册不再入库 */
  imported: number
  /** 店铺 ID */
  shop_id: string
  info: {
    day_upload: string
    mouth_upload: string
  }
}

/** 比价结果里的一条外部商家报价（由 gxhy 以图搜图结果映射而来） */
export interface PriceCompareItem {
  /** 源站商品 uuid，列表渲染的稳定 key（2026-12-17 实测整页唯一；pid 同页可重复） */
  id: string
  description: string
  merchant: string
  /** 档口店铺 uid（上游 holder；图搜结果 uid 字段恒为 null），拼源店铺页链接用，缺失为空串 */
  merchantUid: string
  price: number | null
  imageUrl: string
  /** 商品上架时间（上游 createdTime 毫秒时间戳），缺失为 null */
  createdTime: number | null
}

/** 比价接口响应：items 已按 price 升序（null 价沉底）；myPrice 为本店价格（DB 字符串解析，无效为 null） */
export interface PriceCompareResult {
  items: PriceCompareItem[]
  myPrice: number | null
}

/** 搬运：源店铺（浏览过即存，按最近使用排序） */
export interface SourceShop {
  uid: string
  name: string
  icon_url: string
  last_used_at: string
  /** 该店累计搬运成功数（transfer_records 聚合） */
  transfer_count: number
}

/** 搬运：源商品（gxhy1688 列表/详情行映射后的统一形状） */
export interface TransferSourceProduct {
  code: string
  description: string
  price: number | null
  picture_count: number
  media_type: number
  /** media_type === 1 时为 true，前端据此禁用搬运按钮 */
  is_video: boolean
  pics: string[]
  /** 商品上架时间（毫秒时间戳，已修正上游 +200 年偏移；缺失为 null） */
  created_time: number | null
  /** 归属源店铺 uid（详情行 userCode，可能为空） */
  source_uid: string
  /** 本地已有成功搬运记录 */
  transferred: boolean
}

/** 搬运：自己账号的标签（getUserlabelsWithProduct 映射） */
export interface TransferLabel {
  label_id: string
  label_name: string
  sort: number
}

/** 搬运：源店铺的标签（myStoreInfoV2 userLabel 映射，列表筛选用；productCount 服务端全 0 不可信故丢弃） */
export interface TransferShopLabel {
  label_id: string
  label_name: string
  label_url: string
  sort: number
}

/** 搬运：一条搬运记录 */
export interface TransferRecord {
  id: number
  source_code: string
  source_uid: string
  new_pid: string
  new_code: string
  price: number
  labels: string[]
  /** pending / success / failed_cleaned */
  status: string
  error: string | null
  created_at: string
  updated_at: string
}

/** 搬运：单件搬运结果 */
export interface TransferResult {
  record: TransferRecord
  product: { pid: string; code: string }
}

/** 搬运：发货时效选项（addProduct 的 term；字典 getAllTypeAndCrowdAttr data.term。2026-12-15 实测普通账号也生效，列表回填 termName） */
export const TRANSFER_TERM_OPTIONS = [
  { value: 1, label: '24小时内发货' },
  { value: 2, label: '48小时内发货' },
  { value: 5, label: '72小时内发货' },
  { value: 3, label: '7天内发货' },
  { value: 4, label: '15天内发货' },
] as const

/** 搬运：售后服务选项（addProduct 的 serviceId；字典 data.service，hid 的换款/换码不暴露） */
export const TRANSFER_SERVICE_OPTIONS = [
  { value: '1', label: '7天可退换' },
  { value: '5', label: '15天可退换' },
  { value: '6', label: '定制款' },
] as const

export const TRANSFER_DEFAULT_TERM = 1
export const TRANSFER_DEFAULT_SERVICE_ID = '1'
/** 搬运：单件商品最多上传的图片数（目标站 pictureCount 上限，超出只取源图前 N 张） */
export const TRANSFER_MAX_PICS = 9
