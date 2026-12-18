-- 账号隔离：重建唯一约束/主键涉及的表，并补组合索引
-- 外键始终开启：父子表成对重建，新表先指向新父表，重命名后外键自动跟随

-- visitors + product_visitor_relations（后者需一并重建以解除对旧 visitors 的外键引用）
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
);
INSERT INTO visitors_new (id, account_id, ext_visitor_id, nick_name, icon_url, city_name, description, first_seen_at, updated_at)
SELECT id, 'default', ext_visitor_id, nick_name, icon_url, city_name, description, first_seen_at, updated_at FROM visitors;

CREATE TABLE product_visitor_relations_new (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL DEFAULT 'default',
  product_id TEXT NOT NULL,
  visitor_id TEXT NOT NULL,
  date TEXT NOT NULL,
  visit_count INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (visitor_id) REFERENCES visitors_new(id) ON DELETE RESTRICT,
  UNIQUE(product_id, visitor_id, date)
);
INSERT INTO product_visitor_relations_new (id, account_id, product_id, visitor_id, date, visit_count, created_at)
SELECT id, account_id, product_id, visitor_id, date, visit_count, created_at FROM product_visitor_relations;

DROP TABLE product_visitor_relations;
DROP TABLE visitors;
ALTER TABLE visitors_new RENAME TO visitors;
ALTER TABLE product_visitor_relations_new RENAME TO product_visitor_relations;

-- source_shops: PRIMARY KEY(uid) → PRIMARY KEY(account_id, uid)
CREATE TABLE source_shops_new (
  account_id TEXT NOT NULL DEFAULT 'default',
  uid TEXT NOT NULL,
  name TEXT NOT NULL,
  icon_url TEXT DEFAULT '',
  last_used_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (account_id, uid)
);
INSERT INTO source_shops_new (account_id, uid, name, icon_url, last_used_at, created_at)
SELECT 'default', uid, name, icon_url, last_used_at, created_at FROM source_shops;
DROP TABLE source_shops;
ALTER TABLE source_shops_new RENAME TO source_shops;

-- transfer_records: UNIQUE(source_code) → UNIQUE(account_id, source_code)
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
);
INSERT INTO transfer_records_new (id, account_id, source_code, source_uid, new_pid, new_code, price, labels, status, error, created_at, updated_at)
SELECT id, 'default', source_code, source_uid, new_pid, new_code, price, labels, status, error, created_at, updated_at FROM transfer_records;
DROP TABLE transfer_records;
ALTER TABLE transfer_records_new RENAME TO transfer_records;

-- product_labels + product_label_relations（后者需一并重建以改为复合外键）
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
);
INSERT INTO product_labels_new (account_id, label_id, label_name, sort, uid, product_count, created_at, updated_at)
SELECT 'default', label_id, label_name, sort, uid, product_count, created_at, updated_at FROM product_labels;

CREATE TABLE product_label_relations_new (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL DEFAULT 'default',
  product_id TEXT NOT NULL,
  label_id TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (account_id, label_id) REFERENCES product_labels_new(account_id, label_id) ON DELETE CASCADE,
  UNIQUE(product_id, label_id)
);
INSERT INTO product_label_relations_new (id, account_id, product_id, label_id, created_at)
SELECT id, 'default', product_id, label_id, created_at FROM product_label_relations;

DROP TABLE product_label_relations;
DROP TABLE product_labels;
ALTER TABLE product_labels_new RENAME TO product_labels;
ALTER TABLE product_label_relations_new RENAME TO product_label_relations;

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
