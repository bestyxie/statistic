-- 第三方凭证设置（按账号隔离），默认账号预置当前线上凭证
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
