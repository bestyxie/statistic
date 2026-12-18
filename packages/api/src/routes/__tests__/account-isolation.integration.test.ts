import { beforeEach, describe, expect, it } from 'vitest'
import shopsRoutes from '../shops'
import productsRoutes from '../products'
import statsRoutes from '../stats'
import suppliersRoutes from '../suppliers'
import labelsRoutes from '../labels'
import transferRoutes from '../transfer'
import { createInMemoryD1, type LocalD1 } from '../../local-db'
import { fetchWithAccount } from './helpers'

let db: LocalD1
const TODAY = new Date().toISOString().slice(0, 10)

async function seedAccount(accountId: string, suffix: string): Promise<void> {
  const shopId = `shop-${suffix}`
  const productId = `product-${suffix}`
  const labelId = `label-${suffix}`
  const supplierId = `supplier-${suffix}`
  const visitorId = `visitor-${suffix}`
  const txId = `tx-${suffix}`

  await db.prepare('INSERT INTO shops (id, account_id, name) VALUES (?, ?, ?)').bind(shopId, accountId, `Shop ${suffix}`).run()
  await db.prepare('INSERT INTO products (id, account_id, shop_id, name, sku) VALUES (?, ?, ?, ?, ?)').bind(productId, accountId, shopId, `P ${suffix}`, `SKU-${suffix}`).run()
  await db.prepare('INSERT INTO daily_shop_stats (id, account_id, shop_id, date, visitor_count) VALUES (?, ?, ?, ?, ?)').bind(`ds-${suffix}`, accountId, shopId, TODAY, 7).run()
  await db.prepare('INSERT INTO daily_product_stats (id, account_id, product_id, shop_id, date, view_count, viewer_count) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(`dp-${suffix}`, accountId, productId, shopId, TODAY, 7, 7).run()
  await db.prepare('INSERT INTO product_labels (account_id, label_id, label_name) VALUES (?, ?, ?)').bind(accountId, labelId, `Label ${suffix}`).run()
  await db.prepare('INSERT INTO product_label_relations (id, account_id, product_id, label_id) VALUES (?, ?, ?, ?)').bind(`plr-${suffix}`, accountId, productId, labelId).run()
  await db.prepare('INSERT INTO suppliers (id, account_id, wechat_nickname) VALUES (?, ?, ?)').bind(supplierId, accountId, `Supplier ${suffix}`).run()
  await db.prepare('INSERT INTO product_suppliers (id, account_id, product_id, supplier_id) VALUES (?, ?, ?, ?)').bind(`ps-${suffix}`, accountId, productId, supplierId).run()
  await db.prepare('INSERT INTO visitors (id, account_id, ext_visitor_id, nick_name) VALUES (?, ?, ?, ?)').bind(visitorId, accountId, `ext-${suffix}`, `Visitor ${suffix}`).run()
  await db.prepare('INSERT INTO product_visitor_relations (id, account_id, product_id, visitor_id, date, visit_count) VALUES (?, ?, ?, ?, ?, ?)').bind(`pvr-${suffix}`, accountId, productId, visitorId, TODAY, 3).run()
  await db.prepare('INSERT INTO transactions (id, account_id, product_id, shop_id, price, quantity, date) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(txId, accountId, productId, shopId, '100', 2, TODAY).run()
  await db.prepare('INSERT INTO refunds (id, account_id, transaction_id, price, quantity, date) VALUES (?, ?, ?, ?, ?, ?)').bind(`refund-${suffix}`, accountId, txId, '50', 1, TODAY).run()
  await db.prepare('INSERT INTO product_notes (id, account_id, product_id, content) VALUES (?, ?, ?, ?)').bind(`note-${suffix}`, accountId, productId, `Note ${suffix}`).run()
  await db.prepare('INSERT INTO source_shops (account_id, uid, name) VALUES (?, ?, ?)').bind(accountId, `src-${suffix}`, `Src ${suffix}`).run()
  await db.prepare('INSERT INTO transfer_records (account_id, source_code, source_uid, price, status) VALUES (?, ?, ?, ?, ?)').bind(accountId, `code-${suffix}`, `src-${suffix}`, 10, 'success').run()
}

function call(route: Parameters<typeof fetchWithAccount>[0], accountId: string, path: string, options: { method?: string; body?: unknown } = {}): Promise<Response> {
  return fetchWithAccount(
    route,
    new Request(`http://localhost${path}`, {
      method: options.method || (options.body ? 'POST' : 'GET'),
      headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
      body: options.body ? JSON.stringify(options.body) : undefined,
    }),
    { DB: db },
    accountId,
  )
}

beforeEach(async () => {
  db = await createInMemoryD1()
  await seedAccount('acc-a', 'a')
  await seedAccount('acc-b', 'b')
})

describe('账号隔离', () => {
  it('同一上游标识可在不同账号下共存（复合唯一约束）', async () => {
    await db.prepare('INSERT INTO visitors (id, account_id, ext_visitor_id, nick_name) VALUES (?, ?, ?, ?)').bind('v-shared-b', 'acc-b', 'ext-a', 'dup').run()
    await db.prepare('INSERT INTO product_labels (account_id, label_id, label_name) VALUES (?, ?, ?)').bind('acc-b', 'label-a', 'dup label').run()
    await db.prepare('INSERT INTO source_shops (account_id, uid, name) VALUES (?, ?, ?)').bind('acc-b', 'src-a', 'dup src').run()
    await db.prepare('INSERT INTO transfer_records (account_id, source_code, source_uid, price, status) VALUES (?, ?, ?, ?, ?)').bind('acc-b', 'code-a', 'src-b', 20, 'pending').run()

    const visitors = await db.prepare("SELECT COUNT(*) as n FROM visitors WHERE ext_visitor_id = 'ext-a'").first<{ n: number }>()
    expect(visitors?.n).toBe(2)
  })

  it('店铺列表与增删改按账号隔离', async () => {
    const listA = await (await call(shopsRoutes, 'acc-a', '/')).json() as { id: string }[]
    expect(listA.map((s) => s.id)).toEqual(['shop-a'])

    const listB = await (await call(shopsRoutes, 'acc-b', '/')).json() as { id: string }[]
    expect(listB.map((s) => s.id)).toEqual(['shop-b'])

    await call(shopsRoutes, 'acc-b', '/shop-a', { method: 'PUT', body: { name: 'hacked' } })
    await call(shopsRoutes, 'acc-b', '/shop-a', { method: 'DELETE' })
    const shop = await db.prepare('SELECT name FROM shops WHERE id = ?').bind('shop-a').first<{ name: string }>()
    expect(shop?.name).toBe('Shop a')
  })

  it('商品列表、备注与按 ID 查询按账号隔离', async () => {
    const listB = await (await call(productsRoutes, 'acc-b', '/')).json() as { items: { id: string }[] }
    expect(listB.items.map((p) => p.id)).toEqual(['product-b'])

    const notesB = await call(productsRoutes, 'acc-b', '/product-a/notes')
    expect(await notesB.json()).toEqual([])

    const addNoteB = await call(productsRoutes, 'acc-b', '/product-a/notes', { method: 'POST', body: { content: 'x' } })
    expect(addNoteB.status).toBe(404)

    const updateB = await call(productsRoutes, 'acc-b', '/product-a', { method: 'PUT', body: { name: 'hacked', sku: 'SKU-a', price: '1' } })
    expect(updateB.status).toBe(200)
    const product = await db.prepare('SELECT name FROM products WHERE id = ?').bind('product-a').first<{ name: string }>()
    expect(product?.name).toBe('P a')

    const deleteB = await call(productsRoutes, 'acc-b', '/product-a', { method: 'DELETE' })
    expect(deleteB.status).toBe(200)
    const still = await db.prepare('SELECT id FROM products WHERE id = ?').bind('product-a').first()
    expect(still).toBeTruthy()
  })

  it('统计接口（看板、访客、成交、商品）按账号隔离', async () => {
    const dashA = await (await call(statsRoutes, 'acc-a', '/dashboard')).json() as { today: number; yesterday: number; trend: unknown[]; topProducts: { id: string }[]; todayTxCount: number }
    expect(dashA.topProducts.map((p) => p.id)).toEqual(['product-a'])

    const visitorsB = await (await call(statsRoutes, 'acc-b', '/visitors')).json() as { visitors: { id: string }[]; total: number }
    expect(visitorsB.total).toBe(1)
    expect(visitorsB.visitors.map((v) => v.id)).toEqual(['visitor-b'])

    const visitorsBFiltered = await (await call(statsRoutes, 'acc-b', `/visitors?date=${TODAY}&search=Visitor`)).json() as { visitors: { id: string }[]; total: number }
    expect(visitorsBFiltered.total).toBe(1)
    expect(visitorsBFiltered.visitors.map((v) => v.id)).toEqual(['visitor-b'])

    const productStatsB = await call(statsRoutes, 'acc-b', '/product/product-a')
    expect(productStatsB.status).toBe(404)

    const productVisitorsB = await (await call(statsRoutes, 'acc-b', '/product/product-a/visitors')).json()
    expect(productVisitorsB).toEqual([])

    const createTxB = await call(statsRoutes, 'acc-b', '/transactions', { method: 'POST', body: { product_id: 'product-a', shop_id: 'shop-a', price: '10', date: TODAY } })
    expect(createTxB.status).toBe(400)

    const txListB = await (await call(statsRoutes, 'acc-b', '/transactions')).json() as { items: { id: string }[]; total: number }
    expect(txListB.total).toBe(1)
    expect(txListB.items.map((t) => t.id)).toEqual(['tx-b'])

    await call(statsRoutes, 'acc-b', '/transactions/tx-a', { method: 'DELETE' })
    expect(await db.prepare('SELECT id FROM transactions WHERE id = ?').bind('tx-a').first()).toBeTruthy()

    const importB = await call(statsRoutes, 'acc-b', '/import-shop-stats', { method: 'POST', body: { shop_id: 'shop-a', date: TODAY, visitor_count: 1 } })
    expect(importB.status).toBe(400)

    const importVisitorB = await call(statsRoutes, 'acc-b', '/import-by-visitor', {
      method: 'POST',
      body: { shop_id: 'shop-a', date: TODAY, visitor: { uid: 'x', nick_name: null, iconUrl: null }, product_visits: [{ code: 'SKU-a', description: null, picUrl: null, pid: null, visit_count: 1 }] },
    })
    expect(importVisitorB.status).toBe(400)
  })

  it('标签按账号隔离', async () => {
    const labelsB = await (await call(labelsRoutes, 'acc-b', '/')).json() as { label_id: string }[]
    expect(labelsB.map((l) => l.label_id)).toEqual(['label-b'])

    const productLabelsB = await (await call(labelsRoutes, 'acc-b', '/product/product-a')).json()
    expect(productLabelsB).toEqual([])

    const setB = await call(labelsRoutes, 'acc-b', '/product/product-a', { method: 'PUT', body: { label_ids: ['label-b'] } })
    expect(setB.status).toBe(404)

    const salesB = await (await call(statsRoutes, 'acc-b', '/label-sales')).json() as { items: { label_id: string }[] }
    expect(salesB.items.map((i) => i.label_id)).toEqual(['label-b'])
  })

  it('供应商及关联按账号隔离', async () => {
    const listB = await (await call(suppliersRoutes, 'acc-b', '/')).json() as { id: string }[]
    expect(listB.map((s) => s.id)).toEqual(['supplier-b'])

    await call(suppliersRoutes, 'acc-b', '/supplier-a', { method: 'PUT', body: { wechat_nickname: 'hacked' } })
    const supplier = await db.prepare('SELECT wechat_nickname FROM suppliers WHERE id = ?').bind('supplier-a').first<{ wechat_nickname: string }>()
    expect(supplier?.wechat_nickname).toBe('Supplier a')

    const linkB = await call(suppliersRoutes, 'acc-b', '/link', { method: 'POST', body: { product_id: 'product-a', supplier_id: 'supplier-a' } })
    expect(linkB.status).toBe(400)

    const allB = await (await call(suppliersRoutes, 'acc-b', '/all-products')).json() as { product_id: string }[]
    expect(allB.map((r) => r.product_id)).toEqual(['product-b'])
  })

  it('搬运源店铺与记录按账号隔离', async () => {
    const shopsB = await (await call(transferRoutes, 'acc-b', '/shops')).json() as { shops: { uid: string }[] }
    expect(shopsB.shops.map((s) => s.uid)).toEqual(['src-b'])

    await call(transferRoutes, 'acc-b', '/shops/src-a', { method: 'DELETE' })
    const still = await db.prepare("SELECT uid FROM source_shops WHERE account_id = 'acc-a' AND uid = 'src-a'").first()
    expect(still).toBeTruthy()
  })
})
