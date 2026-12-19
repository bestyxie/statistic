-- 账号隔离：账号表、管理员归属账号、业务表增加 account_id（存量数据归属默认账号）

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  disabled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO accounts (id, name) VALUES ('default', '默认账号');

ALTER TABLE admin_users ADD COLUMN account_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE admin_users ADD COLUMN is_super_admin INTEGER NOT NULL DEFAULT 0;
UPDATE admin_users SET is_super_admin = 1 WHERE id = (SELECT id FROM admin_users ORDER BY created_at ASC LIMIT 1);
-- 存量库万一有多个管理员：还挂在 default 上的非首个管理员拆到独立账号，避免下方唯一索引创建失败
UPDATE admin_users SET account_id = 'admin-' || id WHERE account_id = 'default' AND id != (SELECT id FROM admin_users ORDER BY created_at ASC LIMIT 1);
INSERT OR IGNORE INTO accounts (id, name) SELECT 'admin-' || id, '账号 ' || username FROM admin_users WHERE account_id = 'admin-' || id;
CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_users_account ON admin_users(account_id);

ALTER TABLE shops ADD COLUMN account_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE products ADD COLUMN account_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE daily_shop_stats ADD COLUMN account_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE daily_product_stats ADD COLUMN account_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE product_visitor_relations ADD COLUMN account_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE transactions ADD COLUMN account_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE refunds ADD COLUMN account_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE suppliers ADD COLUMN account_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE product_suppliers ADD COLUMN account_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE purchase_records ADD COLUMN account_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE product_notes ADD COLUMN account_id TEXT NOT NULL DEFAULT 'default';
