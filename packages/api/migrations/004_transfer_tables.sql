-- 搬运功能：源店铺表 + 搬运记录表
-- 约束：transfer_records.source_code 唯一（去重依据；强制重搬复用同一条记录覆盖更新）

CREATE TABLE IF NOT EXISTS source_shops (
  uid TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  icon_url TEXT DEFAULT '',
  last_used_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS transfer_records (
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
);
