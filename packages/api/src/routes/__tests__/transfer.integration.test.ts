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

    // 店铺已入库
    const shop = await db.prepare('SELECT name, icon_url FROM source_shops WHERE uid = ?').bind(SRC_UID).first<{ name: string; icon_url: string }>()
    expect(shop).toEqual({ name: '欧美皮具', icon_url: 'http://icon.png' })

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

describe('GET /transfer/source/probe（临时诊断端点，定位生产排序问题后删除）', () => {
  let db: LocalD1

  beforeEach(async () => {
    db = await createInMemoryD1()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('返回上游第 1 页排序统计：首末日期与升降序判定', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).includes('getPersonProductByType')) {
        return wxtResp({
          success: true,
          data: [
            sourceRow({ code: 'old-1', createdTime: 1672531200000 }),
            sourceRow({ code: 'mid-1', createdTime: 1735689600000 }),
            sourceRow({ code: 'mid-2', createdTime: 1748736000000 }),
            sourceRow({ code: 'new-1', createdTime: 1797000000000 }),
          ],
        })
      }
      throw new Error('unexpected ' + String(url))
    })
    vi.stubGlobal('fetch', fetchMock)

    const res = await fetchWithAccount(
      transferRoutes,
      new Request('http://localhost/source/probe?uid=probe-uid'),
      { DB: db },
    )
    expect(res.status).toBe(200)
    const body = await res.json() as { uid: string; rows: number; order: string; first: { code: string; date: string }[]; last: { code: string; date: string }[] }
    expect(body.uid).toBe('probe-uid')
    expect(body.rows).toBe(4)
    expect(body.order).toBe('ASCENDING(异常：旧数据在前)')
    expect(body.first.map((i) => i.code)).toEqual(['old-1', 'mid-1', 'mid-2'])
    expect(body.last.map((i) => i.code)).toEqual(['mid-1', 'mid-2', 'new-1'])
  })

  it('最新在前时判定为正常降序', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).includes('getPersonProductByType')) {
        return wxtResp({
          success: true,
          data: [sourceRow({ code: 'new-1', createdTime: 1797000000000 }), sourceRow({ code: 'old-1', createdTime: 1672531200000 })],
        })
      }
      throw new Error('unexpected ' + String(url))
    })
    vi.stubGlobal('fetch', fetchMock)

    const res = await fetchWithAccount(
      transferRoutes,
      new Request('http://localhost/source/probe?uid=probe-uid'),
      { DB: db },
    )
    const body = await res.json() as { order: string }
    expect(body.order).toBe('DESCENDING(正常：最新在前)')
  })

  it('page 参数映射为上游 pageIndex（page=3 → pageIndex=2），响应带回页码', async () => {
    let sentPageIndex = -1
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).includes('getPersonProductByType')) {
        sentPageIndex = (decryptToObject(String(init?.body), KEY) as { pageIndex: number }).pageIndex
        return wxtResp({ success: true, data: [sourceRow({ createdTime: 1797000000000 }), sourceRow({ createdTime: 1672531200000 })] })
      }
      throw new Error('unexpected ' + String(url))
    })
    vi.stubGlobal('fetch', fetchMock)

    const res = await fetchWithAccount(
      transferRoutes,
      new Request('http://localhost/source/probe?uid=probe-uid&page=3'),
      { DB: db },
    )
    const body = await res.json() as { page: number; rows: number }
    expect(res.status).toBe(200)
    expect(sentPageIndex).toBe(2)
    expect(body.page).toBe(3)
    expect(body.rows).toBe(2)
  })

  it('variant=cookie 请求带 Cookie 头并回显 variant', async () => {
    let cookieHeader: string | undefined
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).includes('getPersonProductByType')) {
        cookieHeader = (init?.headers as Record<string, string>).Cookie
        return wxtResp({ success: true, data: [sourceRow({ createdTime: 1797000000000 }), sourceRow({ createdTime: 1672531200000 })] })
      }
      throw new Error('unexpected ' + String(url))
    })
    vi.stubGlobal('fetch', fetchMock)

    const res = await fetchWithAccount(
      transferRoutes,
      new Request('http://localhost/source/probe?uid=probe-uid&variant=cookie'),
      { DB: db },
    )
    const body = await res.json() as { variant: string }
    expect(res.status).toBe(200)
    expect(cookieHeader).toContain('JSESSIONID=')
    expect(body.variant).toBe('cookie')
  })

  it('缺 uid 返回 400', async () => {
    const res = await fetchWithAccount(
      transferRoutes,
      new Request('http://localhost/source/probe'),
      { DB: db },
    )
    expect(res.status).toBe(400)
  })
})
