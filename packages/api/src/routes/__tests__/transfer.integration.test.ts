import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import transferRoutes from '../transfer'
import { fetchWithAccount } from './helpers'
import { createInMemoryD1, type LocalD1 } from '../../local-db'
import { decryptToObject, encrypt } from '../../utils/crypto'

const KEY = 'wxtdefgabcdawn12'

const GXHY_STORE = 'https://gxhy1688.com/myStore/myStoreInfoV2.action?marketCode=gz'
const GXHY_LIST = 'https://gxhy1688.com/personProduct/getPersonProductByType.action?marketCode=gz'
const GXHY_DETAIL = 'https://gxhy1688.com/personProduct/productPrivateDetailsV2.action?pid='
const YXCAPP_LABELS = 'https://yxcapp.cn/productType/getUserlabelsWithProduct.action?marketCode=gz'
const YXCAPP_ADD = 'https://yxcapp.cn/personProduct/V4/addProduct.action?marketCode=gz'
const YXCAPP_UPLOAD = 'https://yxcapp.cn/fileUpload/upload.action'
const YXCAPP_ATTACH = 'https://yxcapp.cn/personProduct/addPersonProductsWithLabel.action?marketCode=gz'
const YXCAPP_STATUS = 'https://yxcapp.cn/personProduct/updateStatus.action?marketCode=gz'
const YXCAPP_DELETE = 'https://yxcapp.cn/personProduct/deleteArray.action?marketCode=gz'

const SRC_UID = '44c0ac3d612e4220b2507d91bd8c863d'

/** 构造 application/wxt 密文响应 */
function wxtResp(envelope: Record<string, unknown>): Response {
  return new Response(encrypt(envelope, KEY), {
    status: 200,
    headers: { 'Content-Type': 'application/wxt;charset=UTF-8' },
  })
}

/** 构造明文 JSON 响应 */
function jsonResp(payload: Record<string, unknown>): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'Content-Type': 'application/json;charset=UTF-8' },
  })
}

/** 源商品行（vendor 原始形状） */
function sourceRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'src-uuid-1',
    code: '1259736886',
    description: '源头工厂直销',
    price: 888,
    pictureCount: 2,
    mediaType: 0,
    address: '微商相册',
    userCode: SRC_UID,
    createdTime: 8107367806000,
    pics: { picList: ['http://img/0.jpg', 'http://img/1.jpg'] },
    ...overrides,
  }
}

function storeResp() {
  return wxtResp({
    success: true,
    data: {
      user: { nickName: '欧美皮具', iconUrl: 'http://icon.png' },
      userLabel: [
        { label_id: '4190557', uid: SRC_UID, label_name: '古奇', label_url: 'http://label/1.jpg', sort: 0, productCount: 0 },
        { label_id: '4190391', uid: SRC_UID, label_name: '路易威登', label_url: 'http://label/2.jpg', sort: 1, productCount: 0 },
      ],
    },
  })
}

describe('GET /transfer/shops', () => {
  let db: LocalD1

  beforeEach(async () => {
    db = await createInMemoryD1()
  })

  it('按最近使用倒序返回，带搬运成功数', async () => {
    await db.prepare("INSERT INTO source_shops (uid, name, last_used_at) VALUES (?, ?, datetime('now', '-2 day'))").bind('uid-a', '店A').run()
    await db.prepare("INSERT INTO source_shops (uid, name, last_used_at) VALUES (?, ?, datetime('now'))").bind('uid-b', '店B').run()
    await db.prepare("INSERT INTO transfer_records (source_code, source_uid, price, status) VALUES ('c1', 'uid-a', 100, 'success')").run()
    await db.prepare("INSERT INTO transfer_records (source_code, source_uid, price, status) VALUES ('c2', 'uid-a', 100, 'failed_cleaned')").run()

    const res = await fetchWithAccount(transferRoutes, new Request('http://localhost/shops'), { DB: db })

    expect(res.status).toBe(200)
    const body = await res.json() as { shops: { uid: string; transfer_count: number }[] }
    expect(body.shops.map((s) => s.uid)).toEqual(['uid-b', 'uid-a'])
    expect(body.shops.find((s) => s.uid === 'uid-a')?.transfer_count).toBe(1)
  })

  it('空列表返回空数组', async () => {
    const res = await fetchWithAccount(transferRoutes, new Request('http://localhost/shops'), { DB: db })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ shops: [] })
  })
})

describe('DELETE /transfer/shops/:uid', () => {
  let db: LocalD1

  beforeEach(async () => {
    db = await createInMemoryD1()
  })

  it('删除店铺但保留搬运记录', async () => {
    await db.prepare('INSERT INTO source_shops (uid, name) VALUES (?, ?)').bind('uid-a', '店A').run()
    await db.prepare("INSERT INTO transfer_records (source_code, source_uid, price, status) VALUES ('c1', 'uid-a', 100, 'success')").run()

    const res = await fetchWithAccount(transferRoutes, new Request('http://localhost/shops/uid-a', { method: 'DELETE' }), { DB: db })

    expect(res.status).toBe(200)
    const shops = await db.prepare('SELECT COUNT(*) as cnt FROM source_shops').first<{ cnt: number }>()
    const records = await db.prepare('SELECT COUNT(*) as cnt FROM transfer_records').first<{ cnt: number }>()
    expect(shops?.cnt).toBe(0)
    expect(records?.cnt).toBe(1)
  })
})

describe('GET /transfer/source/list', () => {
  let db: LocalD1
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    db = await createInMemoryD1()
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const call = (query: string) =>
    fetchWithAccount(transferRoutes, new Request(`http://localhost/source/list${query}`), { DB: db })

  it('拉店铺信息 + 加密请求商品列表，店铺入库，条目带搬运标记', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === GXHY_STORE) return storeResp()
      if (url === GXHY_LIST) return wxtResp({ success: true, data: [
        sourceRow(),
        sourceRow({ code: '222', mediaType: 1, createdTime: null }),
        sourceRow({ code: '333', createdTime: Date.UTC(2026, 0, 2), description: '第一行\\n第二行\\t制表\\r回车' }),
      ] })
      throw new Error('unexpected ' + url)
    })
    await db.prepare("INSERT INTO transfer_records (source_code, source_uid, price, status) VALUES ('1259736886', ?, 100, 'success')").bind(SRC_UID).run()

    const res = await call('?uid=' + SRC_UID)

    expect(res.status).toBe(200)
    const body = await res.json() as {
      shop: { uid: string; name: string; icon_url: string; labels: { label_id: string; label_name: string }[] }
      items: { code: string; transferred: boolean; is_video: boolean }[]
      has_more: boolean
    }
    expect(body.shop).toEqual({
      uid: SRC_UID, name: '欧美皮具', icon_url: 'http://icon.png',
      labels: [
        { label_id: '4190557', label_name: '古奇', label_url: 'http://label/1.jpg', sort: 0 },
        { label_id: '4190391', label_name: '路易威登', label_url: 'http://label/2.jpg', sort: 1 },
      ],
    })
    expect(body.items).toHaveLength(3)
    expect(body.items[0]).toMatchObject({
      code: '1259736886', transferred: true, is_video: false, price: 888, picture_count: 2,
      source_uid: SRC_UID, created_time: Date.UTC(2026, 10, 30, 6, 36, 46),
    })
    expect(body.items[1]).toMatchObject({ code: '222', transferred: false, is_video: true, created_time: null })
    expect(body.items[2]).toMatchObject({
      code: '333', created_time: Date.UTC(2026, 0, 2),
      description: '第一行 第二行 制表 回车',
    })

    // 店铺已入库（含标签缓存与抓取时间，供下次浏览跳过店铺接口）
    const shop = await db.prepare('SELECT name, icon_url, labels_cache, info_fetched_at FROM source_shops WHERE uid = ?').bind(SRC_UID).first<{ name: string; icon_url: string; labels_cache: string; info_fetched_at: string }>()
    expect(shop?.name).toBe('欧美皮具')
    expect(shop?.icon_url).toBe('http://icon.png')
    expect(JSON.parse(shop?.labels_cache || '[]')).toHaveLength(2)
    expect(shop?.info_fetched_at).toBeTruthy()

    // 列表请求体为加密参数
    const listCall = fetchMock.mock.calls.find((c) => c[0] === GXHY_LIST) as [string, RequestInit]
    expect(decryptToObject(listCall[1].body as string, KEY)).toEqual({
      keyWord: '', pageIndex: 0, pageSize: 50, uid: SRC_UID, labels: [], type: 0, returnCount: 1,
    })

    // vendor 请求都带 User-Agent（无 UA 会被 gxhy1688 打 500，线上踩过）
    const storeCall = fetchMock.mock.calls.find((c) => c[0] === GXHY_STORE) as [string, RequestInit]
    expect((storeCall[1].headers as Record<string, string>)['User-Agent']).toBeTruthy()
    expect((listCall[1].headers as Record<string, string>)['User-Agent']).toBeTruthy()
  })

  it('keyword 透传，返回满页 has_more 为 true', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === GXHY_STORE) return storeResp()
      if (url === GXHY_LIST) return wxtResp({ success: true, data: [sourceRow(), sourceRow({ code: '2' })] })
      throw new Error('unexpected ' + url)
    })

    const res = await call(`?uid=${SRC_UID}&page=3&page_size=2&keyword=绿色`)

    const body = await res.json() as { has_more: boolean; items: unknown[] }
    expect(body.has_more).toBe(true)
    const listCall = fetchMock.mock.calls.find((c) => c[0] === GXHY_LIST) as [string, RequestInit]
    expect(decryptToObject(listCall[1].body as string, KEY)).toMatchObject({ keyWord: '绿色', pageIndex: 2, pageSize: 2, type: 4 })
  })

  it('传 label 时按 label_id 过滤（labels:[id] + type:1）', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === GXHY_STORE) return storeResp()
      if (url === GXHY_LIST) return wxtResp({ success: true, data: [sourceRow()] })
      throw new Error('unexpected ' + url)
    })

    const res = await call(`?uid=${SRC_UID}&label=4190557`)

    expect(res.status).toBe(200)
    const listCall = fetchMock.mock.calls.find((c) => c[0] === GXHY_LIST) as [string, RequestInit]
    expect(decryptToObject(listCall[1].body as string, KEY)).toMatchObject({
      labels: ['4190557'], type: 1, pageIndex: 0, pageSize: 50, uid: SRC_UID,
    })
  })

  it('店铺接口失败返回 400', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === GXHY_STORE) return wxtResp({ success: false, msg: '店铺不存在' })
      throw new Error('unexpected ' + url)
    })

    const res = await call('?uid=nope')

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: '店铺不存在' })
  })
})

describe('GET /transfer/source/detail', () => {
  let db: LocalD1
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    db = await createInMemoryD1()
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('按 code 取详情并映射，附搬运标记', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === GXHY_DETAIL + '1259736886') return wxtResp({ success: true, data: { product: sourceRow() } })
      throw new Error('unexpected ' + url)
    })

    const res = await fetchWithAccount(transferRoutes, new Request('http://localhost/source/detail?code=1259736886'), { DB: db })

    expect(res.status).toBe(200)
    const body = await res.json() as { product: { code: string; pics: string[]; source_uid: string; transferred: boolean } }
    expect(body.product).toMatchObject({
      code: '1259736886', price: 888, picture_count: 2,
      pics: ['http://img/0.jpg', 'http://img/1.jpg'],
      source_uid: SRC_UID, transferred: false,
      created_time: Date.UTC(2026, 10, 30, 6, 36, 46),
    })

    // 详情 GET 也带 User-Agent（无 UA 会被 gxhy1688 打 500）
    const detailCall = fetchMock.mock.calls.find((c) => c[0] === GXHY_DETAIL + '1259736886') as [string, RequestInit]
    expect((detailCall[1]?.headers as Record<string, string> | undefined)?.['User-Agent']).toBeTruthy()
  })

  it('详情失败返回 502', async () => {
    fetchMock.mockRejectedValue(new Error('network down'))

    const res = await fetchWithAccount(transferRoutes, new Request('http://localhost/source/detail?code=x'), { DB: db })

    expect(res.status).toBe(502)
  })
})

describe('GET /transfer/labels', () => {
  let db: LocalD1
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    db = await createInMemoryD1()
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('代查自己账号标签', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === YXCAPP_LABELS) return jsonResp({ success: true, data: [{ label_id: '3395367', label_name: '宝格丽', sort: 22, productCount: 41 }] })
      throw new Error('unexpected ' + url)
    })

    const res = await fetchWithAccount(transferRoutes, new Request('http://localhost/labels'), { DB: db })

    expect(res.status).toBe(200)
    const body = await res.json() as { labels: { label_id: string; label_name: string }[] }
    expect(body.labels).toEqual([{ label_id: '3395367', label_name: '宝格丽', sort: 22 }])
  })

  it('上游失败返回 502', async () => {
    fetchMock.mockResolvedValue(jsonResp({ success: false, msg: '没有登录或登陆超时，请重新登录！', code: 'U1008' }))

    const res = await fetchWithAccount(transferRoutes, new Request('http://localhost/labels'), { DB: db })

    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: '没有登录或登陆超时，请重新登录！' })
  })
})

describe('POST /transfer', () => {
  let db: LocalD1
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    db = await createInMemoryD1()
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await db.prepare('INSERT INTO source_shops (uid, name) VALUES (?, ?)').bind(SRC_UID, '欧美皮具').run()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const call = (body: Record<string, unknown>) =>
    fetchWithAccount(transferRoutes, new Request('http://localhost/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }), { DB: db })

  /** happy path 的 vendor mock：详情 → addProduct → 两张图 → 传图 ×2 → 挂标签 → 上架 */
  function mockHappyPath(labels: string[]) {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === GXHY_DETAIL + '1259736886') return wxtResp({ success: true, data: { product: sourceRow() } })
      if (url === YXCAPP_ADD) {
        const body = JSON.parse(init?.body as string)
        return jsonResp({ success: true, data: { pid: 'new-pid', code: 'new-code-uuid', productCode: '1265240058' }, _body: body })
      }
      if (url === 'http://img/0.jpg' || url === 'http://img/1.jpg') return new Response('fake-jpeg-bytes')
      if (url === YXCAPP_UPLOAD) return jsonResp({ success: true, data: null })
      if (url === YXCAPP_ATTACH) {
        expect(init?.body).toBe(JSON.stringify({ label: labels, product: ['new-pid'] }))
        return jsonResp({ success: true, data: null })
      }
      if (url === YXCAPP_STATUS) return jsonResp({ success: true, data: null })
      throw new Error('unexpected ' + url)
    })
  }

  const baseBody = {
    source_uid: SRC_UID,
    source_code: '1259736886',
    price: 878,
    labels: ['3395367'],
    description: '改价后的描述',
  }

  it('全流程成功：建品（价格走 gVos）→ 逐图上传 → 挂标签 → 上架，记录置 success', async () => {
    mockHappyPath(['3395367'])

    const res = await call(baseBody)

    expect(res.status).toBe(200)
    const body = await res.json() as { record: { status: string; new_pid: string }; product: { pid: string; code: string } }
    expect(body.record.status).toBe('success')
    expect(body.record.new_pid).toBe('new-pid')
    expect(body.product).toEqual({ pid: 'new-pid', code: '1265240058' })

    // addProduct 参数：价格在 gVos[0].specGoodsPrice，描述为用户改后的；时效/售后默认值
    const addCall = fetchMock.mock.calls.find((c) => c[0] === YXCAPP_ADD) as [string, RequestInit]
    const addBody = JSON.parse(addCall[1].body as string)
    expect(addBody).toMatchObject({
      description: '改价后的描述',
      mediaType: '0',
      pictureCount: '2',
      gVos: [{ specName: '默认规格', specGoodsPrice: 878, specGoodsStorage: 99 }],
      labels: [],
      term: 1,
      serviceId: '1',
    })

    // 两次上传：FormData 带 name/pid/authorizedCode(Base64(code))
    const uploads = fetchMock.mock.calls.filter((c) => c[0] === YXCAPP_UPLOAD) as [string, RequestInit][]
    expect(uploads).toHaveLength(2)
    uploads.forEach(([u, init], i) => {
      const fd = init.body as FormData
      expect(fd.get('name')).toBe(`${i}.jpg`)
      expect(fd.get('pid')).toBe('new-pid')
      expect(fd.get('authorizedCode')).toBe(btoa('new-code-uuid'))
      expect(fd.get('pc_private_product_flag')).toBe('true')
      expect(u).toBe(YXCAPP_UPLOAD)
    })

    // 上架调用
    const statusCall = fetchMock.mock.calls.find((c) => c[0] === YXCAPP_STATUS) as [string, RequestInit]
    expect(JSON.parse(statusCall[1].body as string)).toEqual({ id: 'new-pid', status: '1' })

    // 记录落库
    const record = await db.prepare('SELECT * FROM transfer_records WHERE source_code = ?').bind('1259736886').first<{ status: string; new_code: string; labels: string; price: number }>()
    expect(record).toMatchObject({ status: 'success', new_code: '1265240058', labels: '["3395367"]', price: 878 })
  })

  it('传 term/service_id 时按所选值建品（72小时 + 15天可退换）', async () => {
    mockHappyPath(['3395367'])

    const res = await call({ ...baseBody, term: 5, service_id: '5' })

    expect(res.status).toBe(200)
    const addCall = fetchMock.mock.calls.find((c) => c[0] === YXCAPP_ADD) as [string, RequestInit]
    const addBody = JSON.parse(addCall[1].body as string)
    expect(addBody.term).toBe(5)
    expect(addBody.serviceId).toBe('5')
  })

  it('term/service_id 不在选项字典内返回 400', async () => {
    const res = await call({ ...baseBody, term: 99 })

    expect(res.status).toBe(400)
    const body = await res.json() as { error: string }
    expect(body.error).toContain('term')
  })

  it('无标签时跳过挂标签步骤', async () => {
    mockHappyPath([])
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === YXCAPP_ATTACH) throw new Error('should not attach')
      return mockRoute(url, init)
    })

    await call({ ...baseBody, labels: [] })

    expect(fetchMock.mock.calls.some((c) => c[0] === YXCAPP_ATTACH)).toBe(false)
    const record = await db.prepare('SELECT labels FROM transfer_records WHERE source_code = ?').bind('1259736886').first<{ labels: string }>()
    expect(record?.labels).toBe('[]')
  })

  it('已有成功记录且未 force 时返回 409 附历史', async () => {
    await db.prepare("INSERT INTO transfer_records (source_code, source_uid, price, status, new_code) VALUES ('1259736886', ?, 878, 'success', '1265240058')").bind(SRC_UID).run()

    const res = await call(baseBody)

    expect(res.status).toBe(409)
    const body = await res.json() as { error: string; record: { new_code: string } }
    expect(body.error).toContain('已搬运')
    expect(body.record.new_code).toBe('1265240058')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('force=true 覆盖历史记录重搬', async () => {
    await db.prepare("INSERT INTO transfer_records (source_code, source_uid, price, status, new_code) VALUES ('1259736886', ?, 878, 'success', '旧编码')").bind(SRC_UID).run()
    mockHappyPath([])

    const res = await call({ ...baseBody, labels: [], force: true })

    expect(res.status).toBe(200)
    const count = await db.prepare('SELECT COUNT(*) as cnt FROM transfer_records').first<{ cnt: number }>()
    expect(count?.cnt).toBe(1)
    const record = await db.prepare('SELECT new_code, price FROM transfer_records').first<{ new_code: string; price: number }>()
    expect(record).toEqual({ new_code: '1265240058', price: 878 })
  })

  it('失败记录不拦截重搬', async () => {
    await db.prepare("INSERT INTO transfer_records (source_code, source_uid, price, status) VALUES ('1259736886', ?, 878, 'failed_cleaned')").bind(SRC_UID).run()
    mockHappyPath([])

    const res = await call({ ...baseBody, labels: [] })

    expect(res.status).toBe(200)
  })

  it('视频商品返回 400 不建记录', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === GXHY_DETAIL + '1259736886') return wxtResp({ success: true, data: { product: sourceRow({ mediaType: 1 }) } })
      throw new Error('unexpected ' + url)
    })

    const res = await call(baseBody)

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: '暂不支持视频商品' })
    const count = await db.prepare('SELECT COUNT(*) as cnt FROM transfer_records').first<{ cnt: number }>()
    expect(count?.cnt).toBe(0)
  })

  it('图片超过 9 张返回 400', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === GXHY_DETAIL + '1259736886') return wxtResp({ success: true, data: { product: sourceRow({ pictureCount: 12 }) } })
      throw new Error('unexpected ' + url)
    })

    const res = await call(baseBody)

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: '图片数量超过 9 张上限' })
  })

  it('传图中途失败：清理半成品，记录 failed_cleaned，返回 502', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === GXHY_DETAIL + '1259736886') return wxtResp({ success: true, data: { product: sourceRow() } })
      if (url === YXCAPP_ADD) return jsonResp({ success: true, data: { pid: 'new-pid', code: 'new-code-uuid', productCode: '1265' } })
      if (url === 'http://img/0.jpg') return new Response('fake')
      if (url === 'http://img/1.jpg') throw new Error('image fetch failed')
      if (url === YXCAPP_UPLOAD) {
        return jsonResp({ success: true, data: null })
      }
      if (url === YXCAPP_DELETE) return jsonResp({ success: true, data: null })
      throw new Error('unexpected ' + url)
    })

    const res = await call(baseBody)

    expect(res.status).toBe(502)
    const body = await res.json() as { error: string; cleanup: string }
    expect(body.cleanup).toBe('cleaned')
    const record = await db.prepare('SELECT status, error FROM transfer_records WHERE source_code = ?').bind('1259736886').first<{ status: string; error: string }>()
    expect(record?.status).toBe('failed_cleaned')
    expect(record?.error).toContain('image fetch failed')
    // 清理调用过
    const delCall = fetchMock.mock.calls.find((c) => c[0] === YXCAPP_DELETE) as [string, RequestInit] | undefined
    expect(delCall && JSON.parse(delCall[1].body as string)).toEqual(['new-pid'])
    // 没走上架
    expect(fetchMock.mock.calls.some((c) => c[0] === YXCAPP_STATUS)).toBe(false)
  })

  it('addProduct 失败（Cookie 失效）：记录 failed_cleaned，无需清理，返回 502', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === GXHY_DETAIL + '1259736886') return wxtResp({ success: true, data: { product: sourceRow() } })
      if (url === YXCAPP_ADD) return jsonResp({ success: false, code: 'U1008', msg: '没有登录或登陆超时，请重新登录！' })
      throw new Error('unexpected ' + url)
    })

    const res = await call(baseBody)

    expect(res.status).toBe(502)
    const body = await res.json() as { error: string; cleanup: string }
    expect(body).toMatchObject({ error: '没有登录或登陆超时，请重新登录！', cleanup: 'none' })
    const record = await db.prepare('SELECT status FROM transfer_records WHERE source_code = ?').bind('1259736886').first<{ status: string }>()
    expect(record?.status).toBe('failed_cleaned')
  })

  it('缺 source_code 返回 400', async () => {
    const res = await call({ ...baseBody, source_code: '' })

    expect(res.status).toBe(400)
  })

  /** happy path 各 URL 的默认路由（供无标签用例二次包装） */
  async function mockRoute(url: string, init?: RequestInit): Promise<Response> {
    if (url === GXHY_DETAIL + '1259736886') return wxtResp({ success: true, data: { product: sourceRow() } })
    if (url === YXCAPP_ADD) return jsonResp({ success: true, data: { pid: 'new-pid', code: 'new-code-uuid', productCode: '1265240058' } })
    if (url === 'http://img/0.jpg' || url === 'http://img/1.jpg') return new Response('fake-jpeg-bytes')
    if (url === YXCAPP_UPLOAD) return jsonResp({ success: true, data: null })
    if (url === YXCAPP_STATUS) return jsonResp({ success: true, data: null })
    if (url === YXCAPP_DELETE) return jsonResp({ success: true, data: null })
    throw new Error('unexpected ' + url + ' ' + (init?.method || ''))
  }
})

describe('GET /transfer/source/list 上游降级检测与店铺信息缓存', () => {
  let db: LocalD1
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    db = await createInMemoryD1()
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  /** 降级冷却是模块级状态，每个用例重新加载模块保证独立 */
  const loadRoutes = async () => {
    vi.resetModules()
    const mod = await import('../transfer')
    return mod.default
  }

  const call = (routes: typeof transferRoutes, query: string) =>
    fetchWithAccount(routes, new Request(`http://localhost/source/list${query}`), { DB: db })

  /** WAF 惩罚池返回的过期旧数据（多数是多年前数据，夹杂少量较新日期） */
  const degradedListResp = () => wxtResp({
    success: true,
    data: [
      sourceRow({ code: 'old-1', createdTime: 1696900000000 }),
      sourceRow({ code: 'old-2', createdTime: 1733277600000 }),
      sourceRow({ code: 'old-3', createdTime: 1696900001000 }),
    ],
  })

  it('上游返回过期旧数据（超过半数早于一年）→ 503 明确报错，不把旧数据当正常列表吐出', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === GXHY_STORE) return storeResp()
      if (url === GXHY_LIST) return degradedListResp()
      throw new Error('unexpected ' + url)
    })
    const routes = await loadRoutes()

    const res = await call(routes, '?uid=' + SRC_UID)

    expect(res.status).toBe(503)
    const body = await res.json() as { error: string }
    expect(body.error).toContain('限流')
  })

  it('降级进入冷却：冷却期内再次请求直接 503，一个上游请求都不发', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === GXHY_STORE) return storeResp()
      if (url === GXHY_LIST) return degradedListResp()
      throw new Error('unexpected ' + url)
    })
    const routes = await loadRoutes()
    await call(routes, '?uid=' + SRC_UID)
    const callsAfterFirst = fetchMock.mock.calls.length

    const res = await call(routes, '?uid=' + SRC_UID)

    expect(res.status).toBe(503)
    const body = await res.json() as { error: string }
    expect(body.error).toContain('冷却')
    expect(fetchMock.mock.calls.length).toBe(callsAfterFirst)
  })

  it('冷却窗口过后恢复正常：近期数据正常返回 200', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === GXHY_STORE) return storeResp()
      if (url === GXHY_LIST) return degradedListResp()
      throw new Error('unexpected ' + url)
    })
    const routes = await loadRoutes()
    await call(routes, '?uid=' + SRC_UID)

    vi.advanceTimersByTime(5 * 60_000 + 1000)
    const now = Date.now()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === GXHY_STORE) return storeResp()
      if (url === GXHY_LIST) return wxtResp({ success: true, data: [
        sourceRow({ createdTime: now - 24 * 3600_000 }),
        sourceRow({ code: 'older', createdTime: now - 48 * 3600_000 }),
      ] })
      throw new Error('unexpected ' + url)
    })
    const res = await call(routes, '?uid=' + SRC_UID)

    expect(res.status).toBe(200)
    const body = await res.json() as { items: { code: string }[] }
    expect(body.items.map((i) => i.code)).toEqual(['1259736886', 'older'])
  })

  it('时间戳相同（同日多条）在一年内，不误报降级', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === GXHY_STORE) return storeResp()
      if (url === GXHY_LIST) return wxtResp({ success: true, data: [
        sourceRow({ createdTime: 1797000000000 }),
        sourceRow({ code: 'same-day', createdTime: 1797000000000 }),
      ] })
      throw new Error('unexpected ' + url)
    })
    const routes = await loadRoutes()

    const res = await call(routes, '?uid=' + SRC_UID)

    expect(res.status).toBe(200)
  })

  it('乱序的全旧数据（非升序但全是 2023 年）也按过期判定为降级 → 503', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === GXHY_STORE) return storeResp()
      // 8月→1月→5月：整体不是升序，靠时间阈值才能识别
      if (url === GXHY_LIST) return wxtResp({ success: true, data: [
        sourceRow({ code: 'a', createdTime: Date.UTC(2023, 7, 1) }),
        sourceRow({ code: 'b', createdTime: Date.UTC(2023, 0, 1) }),
        sourceRow({ code: 'c', createdTime: Date.UTC(2023, 4, 1) }),
      ] })
      throw new Error('unexpected ' + url)
    })
    const routes = await loadRoutes()

    const res = await call(routes, '?uid=' + SRC_UID)

    expect(res.status).toBe(503)
    const body = await res.json() as { error: string }
    expect(body.error).toContain('限流')
  })

  it('旧数据池混入个别新日期（过半仍是旧数据）也判降级 → 503', async () => {
    const now = Date.now()
    const day = 24 * 3600_000
    const old = Array.from({ length: 49 }, (_, i) => sourceRow({
      code: `old-${i}`,
      createdTime: now - (i < 40 ? 3 : 2) * 365 * day,
    }))
    // 混入一条 30 天内的新日期，放到中间打乱顺序：单看最新时间会漏检
    const rows = [
      ...old.slice(0, 20),
      sourceRow({ code: 'outlier', createdTime: now - 30 * day }),
      ...old.slice(20),
    ]
    fetchMock.mockImplementation(async (url: string) => {
      if (url === GXHY_STORE) return storeResp()
      if (url === GXHY_LIST) return wxtResp({ success: true, data: rows })
      throw new Error('unexpected ' + url)
    })
    const routes = await loadRoutes()

    const res = await call(routes, '?uid=' + SRC_UID)

    expect(res.status).toBe(503)
    const body = await res.json() as { error: string }
    expect(body.error).toContain('限流')
  })

  it('多数条目在一年内、少量一年前的旧商品不算降级，正常返回 200', async () => {
    const now = Date.now()
    const day = 24 * 3600_000
    fetchMock.mockImplementation(async (url: string) => {
      if (url === GXHY_STORE) return storeResp()
      if (url === GXHY_LIST) return wxtResp({ success: true, data: [
        sourceRow({ code: 'recent-1', createdTime: now - 30 * day }),
        sourceRow({ code: 'recent-2', createdTime: now - 60 * day }),
        sourceRow({ code: 'old-1', createdTime: now - 2 * 365 * day }),
      ] })
      throw new Error('unexpected ' + url)
    })
    const routes = await loadRoutes()

    const res = await call(routes, '?uid=' + SRC_UID)

    expect(res.status).toBe(200)
  })

  it('停滞店铺（最新商品在一年以内，如 8 个月前）不算过期，正常返回 200', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === GXHY_STORE) return storeResp()
      if (url === GXHY_LIST) return wxtResp({ success: true, data: [
        sourceRow({ code: 'recent', createdTime: Date.now() - 8 * 30 * 24 * 3600_000 }),
        sourceRow({ code: 'older', createdTime: Date.now() - 10 * 30 * 24 * 3600_000 }),
      ] })
      throw new Error('unexpected ' + url)
    })
    const routes = await loadRoutes()

    const res = await call(routes, '?uid=' + SRC_UID)

    expect(res.status).toBe(200)
  })

  it('店铺信息缓存命中（7 天内）：跳过店铺接口，用缓存的名称与标签', async () => {
    await db.prepare(
      "INSERT INTO source_shops (uid, name, icon_url, labels_cache, info_fetched_at, last_used_at) VALUES (?, ?, ?, ?, datetime('now'), datetime('now', '-1 day'))"
    ).bind(SRC_UID, '缓存店名', 'http://cached.png', JSON.stringify([
      { label_id: 'l1', label_name: '缓存标签', label_url: '', sort: 2 },
    ])).run()
    // 店铺接口被调即抛错，证明走的是缓存
    fetchMock.mockImplementation(async (url: string) => {
      if (url === GXHY_LIST) return wxtResp({ success: true, data: [sourceRow()] })
      throw new Error('unexpected store call ' + url)
    })
    const routes = await loadRoutes()

    const res = await call(routes, '?uid=' + SRC_UID)

    expect(res.status).toBe(200)
    const body = await res.json() as { shop: { name: string; icon_url: string; labels: { label_id: string }[] } }
    expect(body.shop.name).toBe('缓存店名')
    expect(body.shop.icon_url).toBe('http://cached.png')
    expect(body.shop.labels).toEqual([{ label_id: 'l1', label_name: '缓存标签', label_url: '', sort: 2 }])
    // 浏览行为仍刷新最近使用时间
    const row = await db.prepare('SELECT last_used_at FROM source_shops WHERE uid = ?').bind(SRC_UID).first<{ last_used_at: string }>()
    expect(row?.last_used_at).not.toBe(
      (await db.prepare("SELECT datetime('now', '-1 day') as t").first<{ t: string }>())?.t
    )
  })

  it('缓存过期（超过 7 天）：重新拉店铺信息并回写缓存', async () => {
    await db.prepare(
      "INSERT INTO source_shops (uid, name, icon_url, labels_cache, info_fetched_at, last_used_at) VALUES (?, ?, ?, '[]', datetime('now', '-8 day'), datetime('now', '-8 day'))"
    ).bind(SRC_UID, '旧名', '').run()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === GXHY_STORE) return storeResp()
      if (url === GXHY_LIST) return wxtResp({ success: true, data: [sourceRow()] })
      throw new Error('unexpected ' + url)
    })
    const routes = await loadRoutes()

    const res = await call(routes, '?uid=' + SRC_UID)

    expect(res.status).toBe(200)
    const body = await res.json() as { shop: { name: string; labels: { label_id: string }[] } }
    expect(body.shop.name).toBe('欧美皮具')
    expect(body.shop.labels.map((l) => l.label_id)).toEqual(['4190557', '4190391'])
    const row = await db.prepare('SELECT labels_cache, info_fetched_at FROM source_shops WHERE uid = ?').bind(SRC_UID).first<{ labels_cache: string; info_fetched_at: string }>()
    expect(JSON.parse(row?.labels_cache || '[]')).toHaveLength(2)
    expect(row?.info_fetched_at).not.toBe(
      (await db.prepare("SELECT datetime('now', '-8 day') as t").first<{ t: string }>())?.t
    )
  })
})

describe('上游中转（gxhy 出口绕行）', () => {
  let db: LocalD1
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    db = await createInMemoryD1()
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  /** 从代理 URL 里解出真实目标地址，复用按目标路由的 mock 写法 */
  const targetOf = (url: string) => new URL(url).searchParams.get('url') || url

  const PROXY_ENV = {
    DB: undefined,
    UPSTREAM_PROXY_URL: 'https://relay.example/',
    UPSTREAM_PROXY_SECRET: 's3cret',
  }

  it('配置中转后：列表与店铺请求都经代理发出（带密钥头），响应正常解析', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      const target = targetOf(url)
      if (target === GXHY_STORE) return storeResp()
      if (target === GXHY_LIST) return wxtResp({ success: true, data: [sourceRow()] })
      throw new Error('unexpected ' + url)
    })

    const res = await fetchWithAccount(
      transferRoutes,
      new Request('http://localhost/source/list?uid=' + SRC_UID),
      { ...PROXY_ENV, DB: db },
    )

    expect(res.status).toBe(200)
    const body = await res.json() as { shop: { name: string }; items: { code: string }[] }
    expect(body.shop.name).toBe('欧美皮具')
    expect(body.items).toHaveLength(1)
    // 上游调用全部经代理且带密钥
    expect(fetchMock.mock.calls.length).toBe(2)
    for (const [url, init] of fetchMock.mock.calls as [string, RequestInit][]) {
      expect(url).toContain('https://relay.example/?url=')
      expect(targetOf(url)).toContain('gxhy1688.com')
      expect(new Headers(init.headers).get('x-proxy-secret')).toBe('s3cret')
    }
  })

  it('配置中转后：详情请求同样经代理发出', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      const target = targetOf(url)
      if (target === GXHY_DETAIL + '1259736886') return wxtResp({ success: true, data: { product: sourceRow() } })
      throw new Error('unexpected ' + url)
    })

    const res = await fetchWithAccount(
      transferRoutes,
      new Request('http://localhost/source/detail?code=1259736886'),
      { ...PROXY_ENV, DB: db },
    )

    expect(res.status).toBe(200)
    const [url] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toContain('https://relay.example/?url=')
    expect(targetOf(url)).toBe(GXHY_DETAIL + '1259736886')
  })
})
