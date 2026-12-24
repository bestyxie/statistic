import initSqlJs, { type Database as SqlJsDatabase, type Statement } from 'sql.js'
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DB_PATH = resolve(__dirname, '../.wrangler/state/v3/d1/statistic-db.sqlite')
const SCHEMA_PATH = resolve(__dirname, '../../../schema.sql')

/**
 * 构造测试用 D1：内存 SQLite，不落盘、不起 auto-save 定时器。
 * 与 dev 模式的 LocalD1 行为一致（schema + 全部迁移），只是不持久化。
 */
export async function createInMemoryD1(): Promise<LocalD1> {
  const d1 = new LocalD1(null)
  await d1.init()
  return d1
}

class PreparedStatement implements D1PreparedStatement {
  private stmt: Statement

  constructor(stmt: Statement) {
    this.stmt = stmt
  }

  bind(...params: unknown[]) {
    this.stmt.bind(params as number[])
    return this
  }

  async first<T = Record<string, unknown>>(): Promise<T | null>
  async first<T = unknown>(colName: string): Promise<T | null>
  async first<T>(colName?: string): Promise<T | null> {
    if (this.stmt.step()) {
      const row = this.stmt.getAsObject() as Record<string, unknown>
      this.stmt.free()
      if (colName !== undefined) return row[colName] as T
      return row as T
    }
    this.stmt.free()
    return null
  }

  async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    this.stmt.step()
    this.stmt.free()
    return { success: true, meta: emptyMeta(), results: [] }
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const results: T[] = []
    while (this.stmt.step()) {
      results.push(this.stmt.getAsObject() as T)
    }
    this.stmt.free()
    return { success: true, meta: emptyMeta(), results }
  }

  async raw<T = unknown[]>(options?: { columnNames?: false }): Promise<T[]>
  async raw<T = unknown[]>(options: { columnNames: true }): Promise<[string[], ...T[]]>
  async raw<T = unknown[]>(options?: { columnNames?: boolean }): Promise<T[] | [string[], ...T[]]> {
    const rows: T[] = []
    while (this.stmt.step()) {
      rows.push(this.stmt.get() as T)
    }
    this.stmt.free()
    if (options?.columnNames === true) {
      throw new Error('raw with columnNames is not supported in LocalD1')
    }
    return rows
  }
}

function emptyMeta(): D1Meta & Record<string, unknown> {
  return {
    duration: 0,
    size_after: 0,
    rows_read: 0,
    rows_written: 0,
    last_row_id: 0,
    changed_db: false,
    changes: 0,
  }
}

export class LocalD1 implements D1Database {
  private db!: SqlJsDatabase
  private dirty = false
  private readonly dbPath: string | null

  constructor(dbPath: string | null = DB_PATH) {
    this.dbPath = dbPath
  }

  async init() {
    const SQL = await initSqlJs()

    const hasFile = this.dbPath !== null && existsSync(this.dbPath)
    if (hasFile) {
      const buffer = readFileSync(this.dbPath!)
      this.db = new SQL.Database(new Uint8Array(buffer))
    } else {
      this.db = new SQL.Database()
      if (existsSync(SCHEMA_PATH)) {
        const schema = readFileSync(SCHEMA_PATH, 'utf-8')
        this.db.run(schema)
        if (this.dbPath) this.save()
      }
    }

    // 开启外键约束，与线上 Cloudflare D1 行为一致
    this.db.run('PRAGMA foreign_keys = ON')
    // Migrate: add UNIQUE index if missing
    const indexes = this.db.exec("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='products' AND sql LIKE '%shop_id%sku%'")
    if (indexes.length === 0) {
      this.db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_products_shop_sku ON products(shop_id, sku)')
    }

    // Migrate: create visitors table if missing
    const visitorTable = this.db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='visitors'")
    if (visitorTable.length === 0) {
      this.db.run(`
        CREATE TABLE visitors (
          id TEXT PRIMARY KEY,
          ext_visitor_id TEXT UNIQUE NOT NULL,
          nick_name TEXT DEFAULT '',
          icon_url TEXT DEFAULT '',
          city_name TEXT DEFAULT '',
          description TEXT DEFAULT '',
          first_seen_at TEXT DEFAULT (datetime('now')),
          updated_at TEXT DEFAULT (datetime('now'))
        )
      `)
      this.db.run(`
        CREATE TABLE product_visitor_relations (
          id TEXT PRIMARY KEY,
          product_id TEXT NOT NULL,
          visitor_id TEXT NOT NULL,
          date TEXT NOT NULL,
          created_at TEXT DEFAULT (datetime('now')),
          FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
          FOREIGN KEY (visitor_id) REFERENCES visitors(id) ON DELETE RESTRICT,
          UNIQUE(product_id, visitor_id, date)
        )
      `)
      this.dirty = true
    }

    // Migrate: add visit_count column to product_visitor_relations if missing
    const cols = this.db.exec("PRAGMA table_info('product_visitor_relations')")
    const hasVisitCount = cols.length > 0 && cols[0].values.some((col: unknown[]) => col[1] === 'visit_count')
    if (!hasVisitCount) {
      this.db.run('ALTER TABLE product_visitor_relations ADD COLUMN visit_count INTEGER DEFAULT 1')
      this.dirty = true
    }

    // Migrate: add refreshed_at column to products if missing
    const prodCols = this.db.exec("PRAGMA table_info('products')")
    const hasRefreshedAt = prodCols.length > 0 && prodCols[0].values.some((col: unknown[]) => col[1] === 'refreshed_at')
    if (!hasRefreshedAt) {
      this.db.run("ALTER TABLE products ADD COLUMN refreshed_at TEXT DEFAULT ''")
      this.dirty = true
    }

    // Migrate: create transactions table if missing
    const txTable = this.db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='transactions'")
    if (txTable.length === 0) {
      this.db.run(`
        CREATE TABLE transactions (
          id TEXT PRIMARY KEY,
          product_id TEXT NOT NULL,
          shop_id TEXT NOT NULL,
          price TEXT NOT NULL,
          quantity INTEGER DEFAULT 1,
          date TEXT NOT NULL,
          note TEXT DEFAULT '',
          created_at TEXT DEFAULT (datetime('now')),
          FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
          FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE
        )
      `)
      this.dirty = true
    }

    // Migrate: add purchase_price column to transactions if missing
    const txCols = this.db.exec("PRAGMA table_info('transactions')")
    const hasPurchasePrice = txCols.length > 0 && txCols[0].values.some((col: unknown[]) => col[1] === 'purchase_price')
    if (!hasPurchasePrice) {
      this.db.run("ALTER TABLE transactions ADD COLUMN purchase_price TEXT DEFAULT ''")
      this.dirty = true
    }

    // Migrate: create refunds table if missing
    const refundTable = this.db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='refunds'")
    if (refundTable.length === 0) {
      this.db.run(`
        CREATE TABLE refunds (
          id TEXT PRIMARY KEY,
          transaction_id TEXT NOT NULL,
          price TEXT NOT NULL,
          quantity INTEGER DEFAULT 1,
          date TEXT NOT NULL,
          note TEXT DEFAULT '',
          created_at TEXT DEFAULT (datetime('now')),
          FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE
        )
      `)
      this.dirty = true
    }

    // Migrate: create suppliers related tables if missing
    const supplierTable = this.db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='suppliers'")
    if (supplierTable.length === 0) {
      this.db.run(`
        CREATE TABLE suppliers (
          id TEXT PRIMARY KEY,
          wechat_nickname TEXT NOT NULL,
          wechat_id TEXT DEFAULT '',
          remark TEXT DEFAULT '',
          created_at TEXT DEFAULT (datetime('now')),
          updated_at TEXT DEFAULT (datetime('now'))
        )
      `)
      this.dirty = true
    }

    // Migrate: migrate from supplier_products to product_suppliers
    const oldTable = this.db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='supplier_products'")
    const newTable = this.db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='product_suppliers'")
    if (oldTable.length > 0 && newTable.length === 0) {
      // Create new tables
      this.db.run(`
        CREATE TABLE product_suppliers (
          id TEXT PRIMARY KEY,
          product_id TEXT NOT NULL,
          supplier_id TEXT NOT NULL,
          price TEXT DEFAULT '',
          note TEXT DEFAULT '',
          created_at TEXT DEFAULT (datetime('now')),
          updated_at TEXT DEFAULT (datetime('now')),
          FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
          FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE CASCADE,
          UNIQUE(product_id, supplier_id)
        )
      `)
      this.db.run(`
        CREATE TABLE purchase_records_new (
          id TEXT PRIMARY KEY,
          product_supplier_id TEXT NOT NULL,
          price TEXT NOT NULL,
          quantity INTEGER DEFAULT 1,
          purchase_date TEXT NOT NULL,
          note TEXT DEFAULT '',
          created_at TEXT DEFAULT (datetime('now')),
          FOREIGN KEY (product_supplier_id) REFERENCES product_suppliers(id) ON DELETE CASCADE
        )
      `)
      // Migrate data: supplier_products with product_id → product_suppliers
      try {
        const spCols = this.db.exec("PRAGMA table_info('supplier_products')")
        const hasProductId = spCols.length > 0 && spCols[0].values.some((col: unknown[]) => col[1] === 'product_id')
        if (hasProductId) {
          const rows = this.db.exec('SELECT id, supplier_id, product_id, price, created_at, updated_at FROM supplier_products WHERE product_id IS NOT NULL AND product_id != \'\'')
          if (rows.length > 0 && rows[0].values.length > 0) {
            const insertStmt = this.db.prepare('INSERT OR IGNORE INTO product_suppliers (id, product_id, supplier_id, price, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
            for (const row of rows[0].values) {
              insertStmt.bind(row as number[])
              insertStmt.step()
              insertStmt.free()
            }
          }
        }
        // Migrate purchase_records → purchase_records_new (skip if can't map)
        try {
          const prRows = this.db.exec(`
            SELECT pr.id, ps.id, pr.price, pr.quantity, pr.purchase_date, pr.note, pr.created_at
            FROM purchase_records pr
            JOIN supplier_products sp ON pr.supplier_product_id = sp.id
            JOIN product_suppliers ps ON sp.product_id = ps.product_id AND sp.supplier_id = ps.supplier_id
          `)
          if (prRows.length > 0 && prRows[0].values.length > 0) {
            const prInsert = this.db.prepare('INSERT INTO purchase_records_new (id, product_supplier_id, price, quantity, purchase_date, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
            for (const row of prRows[0].values) {
              prInsert.bind(row as number[])
              prInsert.step()
              prInsert.free()
            }
          }
        } catch { /* skip unmappable purchase records */ }
      } catch { /* skip migration errors */ }

      // Swap tables
      this.db.run('DROP TABLE IF EXISTS purchase_records')
      this.db.run('ALTER TABLE purchase_records_new RENAME TO purchase_records')
      this.db.run('DROP TABLE supplier_products')
      this.dirty = true
    }

    // Fresh install: create product_suppliers if neither old nor new table exists
    if (oldTable.length === 0 && newTable.length === 0) {
      const prTable = this.db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='purchase_records'")
      if (prTable.length === 0) {
        this.db.run(`
          CREATE TABLE product_suppliers (
            id TEXT PRIMARY KEY,
            product_id TEXT NOT NULL,
            supplier_id TEXT NOT NULL,
            price TEXT DEFAULT '',
            note TEXT DEFAULT '',
            created_at TEXT DEFAULT (datetime('now')),
            updated_at TEXT DEFAULT (datetime('now')),
            FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
            FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE CASCADE,
            UNIQUE(product_id, supplier_id)
          )
        `)
        this.db.run(`
          CREATE TABLE purchase_records (
            id TEXT PRIMARY KEY,
            product_supplier_id TEXT NOT NULL,
            price TEXT NOT NULL,
            quantity INTEGER DEFAULT 1,
            purchase_date TEXT NOT NULL,
            note TEXT DEFAULT '',
            created_at TEXT DEFAULT (datetime('now')),
            FOREIGN KEY (product_supplier_id) REFERENCES product_suppliers(id) ON DELETE CASCADE
          )
        `)
        this.dirty = true
      }
    }

    // Migrate: create product_labels and product_label_relations if missing
    const labelTable = this.db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='product_labels'")
    if (labelTable.length === 0) {
      this.db.run(`
        CREATE TABLE product_labels (
          label_id TEXT PRIMARY KEY,
          label_name TEXT NOT NULL,
          sort INTEGER DEFAULT 0,
          uid TEXT DEFAULT '',
          product_count INTEGER DEFAULT 0,
          created_at TEXT DEFAULT (datetime('now')),
          updated_at TEXT DEFAULT (datetime('now'))
        )
      `)
      this.db.run(`
        CREATE TABLE product_label_relations (
          id TEXT PRIMARY KEY,
          product_id TEXT NOT NULL,
          label_id TEXT NOT NULL,
          created_at TEXT DEFAULT (datetime('now')),
          FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
          FOREIGN KEY (label_id) REFERENCES product_labels(label_id) ON DELETE CASCADE,
          UNIQUE(product_id, label_id)
        )
      `)
      this.dirty = true
    }

    const noteTable = this.db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='product_notes'")
    if (noteTable.length === 0) {
      this.db.run(`
        CREATE TABLE product_notes (
          id TEXT PRIMARY KEY,
          product_id TEXT NOT NULL,
          content TEXT NOT NULL,
          created_at TEXT DEFAULT (datetime('now')),
          FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
        )
      `)
      this.dirty = true
    }

    // Migrate: create source_shops and transfer_records if missing
    const sourceShopTable = this.db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='source_shops'")
    if (sourceShopTable.length === 0) {
      this.db.run(`
        CREATE TABLE source_shops (
          uid TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          icon_url TEXT DEFAULT '',
          last_used_at TEXT NOT NULL DEFAULT (datetime('now')),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
      `)
      this.dirty = true
    }

    const transferRecordTable = this.db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='transfer_records'")
    if (transferRecordTable.length === 0) {
      this.db.run(`
        CREATE TABLE transfer_records (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          source_code TEXT NOT NULL,
          source_uid TEXT NOT NULL,
          new_pid TEXT DEFAULT '',
          new_code TEXT DEFAULT '',
          price INTEGER NOT NULL,
          labels TEXT NOT NULL DEFAULT '[]',
          status TEXT NOT NULL DEFAULT 'pending',
          error TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(source_code)
        )
      `)
      this.dirty = true
    }

    // Migrate: 账号隔离（accounts、admin_users 归属、业务表 account_id 及唯一约束重建）
    this.migrateAccounts()

    // Auto-save every 5 seconds if dirty（仅持久化模式）
    if (this.dbPath) {
      setInterval(() => { if (this.dirty) this.save() }, 5000)
    }
  }

  private tableExists(name: string): boolean {
    const r = this.db.exec(`SELECT name FROM sqlite_master WHERE type='table' AND name='${name}'`)
    return r.length > 0 && r[0].values.length > 0
  }

  private columnExists(table: string, column: string): boolean {
    if (!this.tableExists(table)) return false
    const r = this.db.exec(`PRAGMA table_info('${table}')`)
    return r.length > 0 && r[0].values.some((row: unknown[]) => row[1] === column)
  }

  private migrateAccounts(): void {
    let changed = false

    if (!this.tableExists('accounts')) {
      this.db.run(`
        CREATE TABLE accounts (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          disabled INTEGER NOT NULL DEFAULT 0,
          created_at TEXT DEFAULT (datetime('now')),
          updated_at TEXT DEFAULT (datetime('now'))
        )
      `)
      changed = true
    }
    this.db.run("INSERT OR IGNORE INTO accounts (id, name) VALUES ('default', '默认账号')")
    this.db.run(`
      CREATE TABLE IF NOT EXISTS account_credentials (
        account_id TEXT PRIMARY KEY,
        yxcapp_holder TEXT NOT NULL DEFAULT '',
        yxcapp_cookie TEXT NOT NULL DEFAULT '',
        aliyizhan_cookie TEXT NOT NULL DEFAULT '',
        aliyizhan_equip_uuid TEXT NOT NULL DEFAULT '',
        updated_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
      )
    `)
    this.db.run(`
      INSERT OR IGNORE INTO account_credentials (account_id, yxcapp_holder, yxcapp_cookie, aliyizhan_cookie, aliyizhan_equip_uuid)
      VALUES (
        'default',
        '79fdffdf554a48559b505e136a79d090',
        'JSESSIONID=aa07b801-7111-4770-9939-64ce88359c6d',
        'JSESSIONID=81c44213-dfd9-49a0-8dda-6b8fe87bbe72',
        'd6d91048-0b2d-3907-87f3-2807aeb5cc9a'
      )
    `)

    if (this.tableExists('admin_users')) {
      if (!this.columnExists('admin_users', 'account_id')) {
        this.db.run("ALTER TABLE admin_users ADD COLUMN account_id TEXT NOT NULL DEFAULT 'default'")
        changed = true
      }
      if (!this.columnExists('admin_users', 'is_super_admin')) {
        this.db.run('ALTER TABLE admin_users ADD COLUMN is_super_admin INTEGER NOT NULL DEFAULT 0')
        this.db.run("UPDATE admin_users SET is_super_admin = 1 WHERE id = (SELECT id FROM admin_users ORDER BY created_at ASC LIMIT 1)")
        changed = true
      }
      // 存量库万一有多个管理员：还挂在 default 上的非首个管理员拆到独立账号，避免下方唯一索引创建失败
      // （限 account_id = 'default'：每次 init 都跑，不得动已归属业务账号的管理员）
      this.db.run("UPDATE admin_users SET account_id = 'admin-' || id WHERE account_id = 'default' AND id != (SELECT id FROM admin_users ORDER BY created_at ASC LIMIT 1)")
      this.db.run("INSERT OR IGNORE INTO accounts (id, name) SELECT 'admin-' || id, '账号 ' || username FROM admin_users WHERE account_id = 'admin-' || id")
      this.db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_users_account ON admin_users(account_id)')
    }

    const simpleTables = [
      'shops', 'products', 'daily_shop_stats', 'daily_product_stats',
      'product_visitor_relations', 'transactions', 'refunds', 'suppliers',
      'product_suppliers', 'purchase_records', 'product_notes',
    ]
    for (const table of simpleTables) {
      if (this.tableExists(table) && !this.columnExists(table, 'account_id')) {
        this.db.run(`ALTER TABLE ${table} ADD COLUMN account_id TEXT NOT NULL DEFAULT 'default'`)
        changed = true
      }
    }

    const rebuildVisitors = this.tableExists('visitors') && !this.columnExists('visitors', 'account_id')
    const rebuildSourceShops = this.tableExists('source_shops') && !this.columnExists('source_shops', 'account_id')
    const rebuildTransferRecords = this.tableExists('transfer_records') && !this.columnExists('transfer_records', 'account_id')
    const rebuildLabels = this.tableExists('product_labels') && !this.columnExists('product_labels', 'account_id')
    const rebuildLabelRelations = this.tableExists('product_label_relations') && !this.columnExists('product_label_relations', 'account_id')

    if (rebuildVisitors || rebuildSourceShops || rebuildTransferRecords || rebuildLabels || rebuildLabelRelations) {
      this.db.run('PRAGMA foreign_keys = OFF')

      if (rebuildVisitors) {
        this.db.run(`
          CREATE TABLE visitors_new (
            id TEXT PRIMARY KEY,
            account_id TEXT NOT NULL DEFAULT 'default',
            ext_visitor_id TEXT NOT NULL,
            nick_name TEXT DEFAULT '',
            icon_url TEXT DEFAULT '',
            city_name TEXT DEFAULT '',
            description TEXT DEFAULT '',
            first_seen_at TEXT DEFAULT (datetime('now')),
            updated_at TEXT DEFAULT (datetime('now')),
            UNIQUE(account_id, ext_visitor_id)
          )
        `)
        this.db.run(`
          INSERT INTO visitors_new (id, account_id, ext_visitor_id, nick_name, icon_url, city_name, description, first_seen_at, updated_at)
          SELECT id, 'default', ext_visitor_id, nick_name, icon_url, city_name, description, first_seen_at, updated_at FROM visitors
        `)
        this.db.run('DROP TABLE visitors')
        this.db.run('ALTER TABLE visitors_new RENAME TO visitors')
      }

      if (rebuildSourceShops) {
        this.db.run(`
          CREATE TABLE source_shops_new (
            account_id TEXT NOT NULL DEFAULT 'default',
            uid TEXT NOT NULL,
            name TEXT NOT NULL,
            icon_url TEXT DEFAULT '',
            last_used_at TEXT NOT NULL DEFAULT (datetime('now')),
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            PRIMARY KEY (account_id, uid)
          )
        `)
        this.db.run(`
          INSERT INTO source_shops_new (account_id, uid, name, icon_url, last_used_at, created_at)
          SELECT 'default', uid, name, icon_url, last_used_at, created_at FROM source_shops
        `)
        this.db.run('DROP TABLE source_shops')
        this.db.run('ALTER TABLE source_shops_new RENAME TO source_shops')
      }

      if (rebuildTransferRecords) {
        this.db.run(`
          CREATE TABLE transfer_records_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            account_id TEXT NOT NULL DEFAULT 'default',
            source_code TEXT NOT NULL,
            source_uid TEXT NOT NULL,
            new_pid TEXT DEFAULT '',
            new_code TEXT DEFAULT '',
            price INTEGER NOT NULL,
            labels TEXT NOT NULL DEFAULT '[]',
            status TEXT NOT NULL DEFAULT 'pending',
            error TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            UNIQUE(account_id, source_code)
          )
        `)
        this.db.run(`
          INSERT INTO transfer_records_new (id, account_id, source_code, source_uid, new_pid, new_code, price, labels, status, error, created_at, updated_at)
          SELECT id, 'default', source_code, source_uid, new_pid, new_code, price, labels, status, error, created_at, updated_at FROM transfer_records
        `)
        this.db.run('DROP TABLE transfer_records')
        this.db.run('ALTER TABLE transfer_records_new RENAME TO transfer_records')
      }

      if (rebuildLabels) {
        this.db.run(`
          CREATE TABLE product_labels_new (
            account_id TEXT NOT NULL DEFAULT 'default',
            label_id TEXT NOT NULL,
            label_name TEXT NOT NULL,
            sort INTEGER DEFAULT 0,
            uid TEXT DEFAULT '',
            product_count INTEGER DEFAULT 0,
            created_at TEXT DEFAULT (datetime('now')),
            updated_at TEXT DEFAULT (datetime('now')),
            PRIMARY KEY (account_id, label_id)
          )
        `)
        this.db.run(`
          INSERT INTO product_labels_new (account_id, label_id, label_name, sort, uid, product_count, created_at, updated_at)
          SELECT 'default', label_id, label_name, sort, uid, product_count, created_at, updated_at FROM product_labels
        `)
      }

      if (rebuildLabelRelations) {
        this.db.run(`
          CREATE TABLE product_label_relations_new (
            id TEXT PRIMARY KEY,
            account_id TEXT NOT NULL DEFAULT 'default',
            product_id TEXT NOT NULL,
            label_id TEXT NOT NULL,
            created_at TEXT DEFAULT (datetime('now')),
            FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
            FOREIGN KEY (account_id, label_id) REFERENCES product_labels(account_id, label_id) ON DELETE CASCADE,
            UNIQUE(product_id, label_id)
          )
        `)
        this.db.run(`
          INSERT INTO product_label_relations_new (id, account_id, product_id, label_id, created_at)
          SELECT id, 'default', product_id, label_id, created_at FROM product_label_relations
        `)
      }

      if (rebuildLabelRelations) this.db.run('DROP TABLE product_label_relations')
      if (rebuildLabels) this.db.run('DROP TABLE product_labels')
      if (rebuildLabels) this.db.run('ALTER TABLE product_labels_new RENAME TO product_labels')
      if (rebuildLabelRelations) this.db.run('ALTER TABLE product_label_relations_new RENAME TO product_label_relations')

      this.db.run('PRAGMA foreign_keys = ON')
      changed = true
    }

    this.db.run(`
      CREATE INDEX IF NOT EXISTS idx_shops_account ON shops(account_id);
      CREATE INDEX IF NOT EXISTS idx_products_account_shop ON products(account_id, shop_id);
      CREATE INDEX IF NOT EXISTS idx_daily_shop_stats_account_date ON daily_shop_stats(account_id, date);
      CREATE INDEX IF NOT EXISTS idx_daily_product_stats_account_date ON daily_product_stats(account_id, date);
      CREATE INDEX IF NOT EXISTS idx_visitors_account ON visitors(account_id);
      CREATE INDEX IF NOT EXISTS idx_product_visitor_relations_account_date ON product_visitor_relations(account_id, date);
      CREATE INDEX IF NOT EXISTS idx_transactions_account_date ON transactions(account_id, date);
      CREATE INDEX IF NOT EXISTS idx_refunds_account ON refunds(account_id);
      CREATE INDEX IF NOT EXISTS idx_suppliers_account ON suppliers(account_id);
      CREATE INDEX IF NOT EXISTS idx_product_suppliers_account ON product_suppliers(account_id);
      CREATE INDEX IF NOT EXISTS idx_purchase_records_account ON purchase_records(account_id);
      CREATE INDEX IF NOT EXISTS idx_product_labels_account ON product_labels(account_id);
      CREATE INDEX IF NOT EXISTS idx_product_label_relations_account ON product_label_relations(account_id);
      CREATE INDEX IF NOT EXISTS idx_product_notes_account ON product_notes(account_id);
      CREATE INDEX IF NOT EXISTS idx_source_shops_account ON source_shops(account_id);
      CREATE INDEX IF NOT EXISTS idx_transfer_records_account ON transfer_records(account_id);
    `)

    // Migrate: add shop info cache columns to source_shops if missing（浏览时 7 天内跳过店铺信息接口，降上游请求量）
    const shopCols = this.db.exec("PRAGMA table_info('source_shops')")
    const shopColNames = shopCols.length > 0 ? shopCols[0].values.map((col: unknown[]) => String(col[1])) : []
    if (!shopColNames.includes('labels_cache')) {
      this.db.run("ALTER TABLE source_shops ADD COLUMN labels_cache TEXT NOT NULL DEFAULT '[]'")
      this.dirty = true
    }
    if (!shopColNames.includes('info_fetched_at')) {
      this.db.run('ALTER TABLE source_shops ADD COLUMN info_fetched_at TEXT')
      this.dirty = true
    }

    if (changed) this.dirty = true
  }

  prepare(sql: string): D1PreparedStatement {
    const stmt = this.db.prepare(sql)
    this.dirty = true
    return new PreparedStatement(stmt)
  }

  async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
    const results: D1Result<T>[] = []
    for (const stmt of statements) {
      results.push(await stmt.run<T>())
    }
    return results
  }

  async exec(query: string): Promise<D1ExecResult> {
    this.db.run(query)
    return { count: 1, duration: 0 }
  }

  withSession(): D1DatabaseSession {
    throw new Error('withSession not supported in LocalD1')
  }

  async dump(): Promise<ArrayBuffer> {
    const data = this.db.export()
    const buffer = new ArrayBuffer(data.byteLength)
    new Uint8Array(buffer).set(data)
    return buffer
  }

  exportSync(): Buffer {
    return Buffer.from(this.db.export())
  }

  save() {
    if (!this.dbPath) return
    const dir = dirname(this.dbPath)
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true })
    }
    writeFileSync(this.dbPath, this.exportSync())
    this.dirty = false
  }
}
