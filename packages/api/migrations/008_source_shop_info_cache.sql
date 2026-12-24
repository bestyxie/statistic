-- 搬运：源店铺加店铺信息缓存列（7 天内重复浏览跳过 myStoreInfoV2，把每次浏览的上游请求从 2 个减到 1 个）
-- 背景：上游 WAF 会按请求频率对生产出口间歇性降级（返回升序旧数据），减少请求量可降低触发概率

ALTER TABLE source_shops ADD COLUMN labels_cache TEXT NOT NULL DEFAULT '[]';
ALTER TABLE source_shops ADD COLUMN info_fetched_at TEXT;
