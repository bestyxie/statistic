CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  disabled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO accounts (id, name) VALUES ('default', '默认账号');

CREATE TABLE IF NOT EXISTS account_credentials (
  account_id TEXT PRIMARY KEY,
  yxcapp_holder TEXT NOT NULL DEFAULT '',
  yxcapp_cookie TEXT NOT NULL DEFAULT '',
  aliyizhan_cookie TEXT NOT NULL DEFAULT '',
  aliyizhan_equip_uuid TEXT NOT NULL DEFAULT '',
  updated_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);

INSERT OR IGNORE INTO account_credentials (account_id, yxcapp_holder, yxcapp_cookie, aliyizhan_cookie, aliyizhan_equip_uuid)
VALUES (
  'default',
  '79fdffdf554a48559b505e136a79d090',
  'JSESSIONID=aa07b801-7111-4770-9939-64ce88359c6d',
  'JSESSIONID=81c44213-dfd9-49a0-8dda-6b8fe87bbe72',
  'd6d91048-0b2d-3907-87f3-2807aeb5cc9a'
);

CREATE TABLE IF NOT EXISTS admin_users (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL DEFAULT 'default',
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  is_super_admin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_users_account ON admin_users(account_id);

CREATE TABLE IF NOT EXISTS shops (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL DEFAULT 'default',
  name TEXT NOT NULL,
  platform TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL DEFAULT 'default',
  shop_id TEXT NOT NULL,
  name TEXT NOT NULL,
  image_url TEXT DEFAULT '',
  description TEXT DEFAULT '',
  sku TEXT DEFAULT '',
  price TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  refreshed_at TEXT DEFAULT '',
  FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE,
  UNIQUE(shop_id, sku)
);

CREATE TABLE IF NOT EXISTS daily_shop_stats (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL DEFAULT 'default',
  shop_id TEXT NOT NULL,
  date TEXT NOT NULL,
  visitor_count INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE,
  UNIQUE(shop_id, date)
);

CREATE TABLE IF NOT EXISTS daily_product_stats (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL DEFAULT 'default',
  product_id TEXT NOT NULL,
  shop_id TEXT NOT NULL,
  date TEXT NOT NULL,
  view_count INTEGER DEFAULT 0,
  viewer_count INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE,
  UNIQUE(product_id, date)
);

-- 访客主表（独立存在，不随商品删除）
CREATE TABLE IF NOT EXISTS visitors (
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

-- 商品-访客关联表（记录某访客某天访问了某商品）
CREATE TABLE IF NOT EXISTS product_visitor_relations (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL DEFAULT 'default',
  product_id TEXT NOT NULL,
  visitor_id TEXT NOT NULL,
  date TEXT NOT NULL,
  visit_count INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (visitor_id) REFERENCES visitors(id) ON DELETE RESTRICT,
  UNIQUE(product_id, visitor_id, date)
);

-- 成交记录
CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL DEFAULT 'default',
  product_id TEXT NOT NULL,
  shop_id TEXT NOT NULL,
  price TEXT NOT NULL,
  quantity INTEGER DEFAULT 1,
  date TEXT NOT NULL,
  note TEXT DEFAULT '',
  purchase_price TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE
);

-- 退款记录（关联成交记录）
CREATE TABLE IF NOT EXISTS refunds (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL DEFAULT 'default',
  transaction_id TEXT NOT NULL,
  price TEXT NOT NULL,
  quantity INTEGER DEFAULT 1,
  date TEXT NOT NULL,
  note TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE
);

-- 供应商
CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL DEFAULT 'default',
  wechat_nickname TEXT NOT NULL,
  wechat_id TEXT DEFAULT '',
  remark TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- 商品-供应商关联（多对多）
CREATE TABLE IF NOT EXISTS product_suppliers (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL DEFAULT 'default',
  product_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  price TEXT DEFAULT '',
  note TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE CASCADE,
  UNIQUE(product_id, supplier_id)
);

-- 拿货记录（关联商品-供应商）
CREATE TABLE IF NOT EXISTS purchase_records (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL DEFAULT 'default',
  product_supplier_id TEXT NOT NULL,
  price TEXT NOT NULL,
  quantity INTEGER DEFAULT 1,
  purchase_date TEXT NOT NULL,
  note TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (product_supplier_id) REFERENCES product_suppliers(id) ON DELETE CASCADE
);

-- Label 定义（从 yxcapp.cn 导入，按账号隔离）
CREATE TABLE IF NOT EXISTS product_labels (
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

INSERT OR IGNORE INTO product_labels (account_id, label_id, label_name) VALUES ('default', '__NONE__', '');

-- 商品-Label 关联（多对多）
CREATE TABLE IF NOT EXISTS product_label_relations (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL DEFAULT 'default',
  product_id TEXT NOT NULL,
  label_id TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (account_id, label_id) REFERENCES product_labels(account_id, label_id) ON DELETE CASCADE,
  UNIQUE(product_id, label_id)
);

-- 商品备注（一个商品可有多条，按 created_at 倒序取最近一条展示）
CREATE TABLE IF NOT EXISTS product_notes (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL DEFAULT 'default',
  product_id TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);

-- 搬运：源店铺（浏览过即存，按账号隔离；labels_cache/info_fetched_at 为店铺信息缓存，7 天内跳过店铺接口）
CREATE TABLE IF NOT EXISTS source_shops (
  account_id TEXT NOT NULL DEFAULT 'default',
  uid TEXT NOT NULL,
  name TEXT NOT NULL,
  icon_url TEXT DEFAULT '',
  labels_cache TEXT NOT NULL DEFAULT '[]',
  info_fetched_at TEXT,
  last_used_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (account_id, uid)
);

-- 搬运：搬运记录（一件一条，按账号去重，强制重搬覆盖更新）
CREATE TABLE IF NOT EXISTS transfer_records (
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
