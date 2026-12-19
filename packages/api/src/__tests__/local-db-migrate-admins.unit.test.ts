import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, dirname } from 'path'
import { describe, expect, it } from 'vitest'
import initSqlJs from 'sql.js'
import { LocalD1 } from '../local-db'

/** 「005 之前」的存量库骨架：业务表齐全（均无 account_id），老 admin_users 里已有两个管理员 */
const LEGACY_SCHEMA = `
  CREATE TABLE shops (id TEXT PRIMARY KEY, name TEXT NOT NULL);
  CREATE TABLE products (id TEXT PRIMARY KEY, shop_id TEXT NOT NULL, sku TEXT NOT NULL, name TEXT NOT NULL);
  CREATE TABLE daily_shop_stats (id TEXT PRIMARY KEY, shop_id TEXT NOT NULL, date TEXT NOT NULL);
  CREATE TABLE daily_product_stats (id TEXT PRIMARY KEY, product_id TEXT NOT NULL, shop_id TEXT NOT NULL, date TEXT NOT NULL);
  CREATE TABLE visitors (
    id TEXT PRIMARY KEY, ext_visitor_id TEXT UNIQUE NOT NULL,
    nick_name TEXT DEFAULT '', icon_url TEXT DEFAULT '', city_name TEXT DEFAULT '', description TEXT DEFAULT '',
    first_seen_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE product_visitor_relations (id TEXT PRIMARY KEY, product_id TEXT NOT NULL, visitor_id TEXT NOT NULL, date TEXT NOT NULL);
  CREATE TABLE transactions (id TEXT PRIMARY KEY, product_id TEXT NOT NULL, shop_id TEXT NOT NULL, price TEXT NOT NULL, quantity INTEGER NOT NULL, date TEXT NOT NULL);
  CREATE TABLE refunds (id TEXT PRIMARY KEY, transaction_id TEXT NOT NULL, price TEXT NOT NULL, quantity INTEGER NOT NULL, date TEXT NOT NULL);
  CREATE TABLE suppliers (id TEXT PRIMARY KEY, wechat_nickname TEXT NOT NULL, wechat_id TEXT NOT NULL);
  CREATE TABLE product_suppliers (id TEXT PRIMARY KEY, product_id TEXT NOT NULL, supplier_id TEXT NOT NULL);
  CREATE TABLE purchase_records (id TEXT PRIMARY KEY, supplier_product_id TEXT NOT NULL, price TEXT NOT NULL, quantity INTEGER NOT NULL, purchase_date TEXT NOT NULL);
  CREATE TABLE product_notes (id TEXT PRIMARY KEY, product_id TEXT NOT NULL, content TEXT NOT NULL);
  CREATE TABLE source_shops (
    uid TEXT PRIMARY KEY, name TEXT NOT NULL, icon_url TEXT DEFAULT '',
    last_used_at TEXT NOT NULL DEFAULT (datetime('now')), created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE transfer_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT, source_code TEXT UNIQUE NOT NULL, source_uid TEXT NOT NULL,
    new_pid TEXT DEFAULT '', new_code TEXT DEFAULT '', price INTEGER NOT NULL, labels TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'pending', error TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE product_labels (
    label_id TEXT PRIMARY KEY, label_name TEXT NOT NULL, sort INTEGER DEFAULT 0, uid TEXT DEFAULT '',
    product_count INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE product_label_relations (id TEXT PRIMARY KEY, product_id TEXT NOT NULL, label_id TEXT NOT NULL, created_at TEXT DEFAULT (datetime('now')));
`

/** 造一个「005 之前」的存量库，验证迁移不因多管理员失败 */
async function legacyDbPath(): Promise<string> {
  const SQL = await initSqlJs()
  const db = new SQL.Database()
  db.run(LEGACY_SCHEMA)
  db.run(`
    CREATE TABLE admin_users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    )
  `)
  db.run("INSERT INTO admin_users (id, username, password_hash, created_at) VALUES ('a1', 'first', 'hash1', '2026-01-01 00:00:00')")
  db.run("INSERT INTO admin_users (id, username, password_hash, created_at) VALUES ('a2', 'second', 'hash2', '2026-01-02 00:00:00')")
  const dir = mkdtempSync(join(tmpdir(), 'statistic-migrate-'))
  const path = join(dir, 'legacy.sqlite')
  writeFileSync(path, Buffer.from(db.export()))
  return path
}

describe('local-db 账号隔离迁移', () => {
  it('存量库有多个管理员时不因唯一索引失败：首个归 default，其余拆到独立账号', async () => {
    const dbPath = await legacyDbPath()
    try {
      const d1 = new LocalD1(dbPath)
      await d1.init()

      const adminsRes = await d1
        .prepare('SELECT id, account_id, is_super_admin FROM admin_users ORDER BY created_at')
        .all<{ id: string; account_id: string; is_super_admin: number }>()
      const admins = adminsRes.results
      expect(admins).toEqual([
        { id: 'a1', account_id: 'default', is_super_admin: 1 },
        { id: 'a2', account_id: 'admin-a2', is_super_admin: 0 },
      ])

      // 拆出的账号在 accounts 表有对应行，登录时 join 不断链
      const account = await d1
        .prepare("SELECT name FROM accounts WHERE id = 'admin-a2'")
        .first<{ name: string }>()
      expect(account?.name).toBe('账号 second')
    } finally {
      rmSync(dirname(dbPath), { recursive: true, force: true })
    }
  })

  it('再次 init 不动已归属各账号的管理员（幂等，不重复拆分）', async () => {
    const dbPath = await legacyDbPath()
    try {
      const first = new LocalD1(dbPath)
      await first.init()

      // 迁移后的正常形态：首个管理员归 default，另一管理员归属业务账号 acc-1（而非 default）
      await first.batch([
        first.prepare("INSERT INTO accounts (id, name) VALUES ('acc-1', '二号账号')"),
        first.prepare("INSERT INTO admin_users (id, username, password_hash, account_id, is_super_admin, created_at) VALUES ('a3', 'third', 'hash3', 'acc-1', 0, '2026-01-03 00:00:00')"),
      ])
      first.save()

      const again = new LocalD1(dbPath)
      await again.init()

      const res = await again
        .prepare('SELECT id, account_id FROM admin_users ORDER BY created_at')
        .all<{ id: string; account_id: string }>()
      expect(res.results).toEqual([
        { id: 'a1', account_id: 'default' },
        { id: 'a2', account_id: 'admin-a2' },
        { id: 'a3', account_id: 'acc-1' },
      ])
    } finally {
      rmSync(dirname(dbPath), { recursive: true, force: true })
    }
  })
})
