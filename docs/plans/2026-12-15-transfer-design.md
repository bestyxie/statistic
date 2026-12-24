# 搬运功能设计

日期：2026-12-15
状态：已确认

## 背景与目标

把调研跑通的「搬运」链路（源契约见 [2026-12-15-gxhy1688-shop-source-api.md](../research/2026-12-15-gxhy1688-shop-source-api.md)，目标契约见 [2026-12-15-yxcapp-product-upload-api.md](../research/2026-12-15-yxcapp-product-upload-api.md)）做成产品功能：从别人的源店铺选商品，一键复制到自己的云相册账号。

## 已确认的决策

| # | 分支 | 决定 |
|---|---|---|
| 1 | 形态 | Web 页面 + API 路由，vendor 请求全走服务端 |
| 2 | 目标账号会话 | 维持硬编码 JSESSIONID（与相册页同款；authorizeV2 自动续权搁置，未实测不押注） |
| 3 | 源侧输入 | 双入口：源店 uid 浏览 + 商品链接/code 单件（`productPrivateDetailsV2`） |
| 4 | 搬运参数 | 弹窗确认：价格（预填源价可改）、标签（自己账号标签多选，可空）、描述（预填可编辑；批量时原样） |
| 5 | 批量语义 | 多选 → 统一设置标签 + 价格策略（原价 / 原价−N）→ 提交前展示每件最终价清单 |
| 6 | 搬运记录 | D1 完整落库，浏览页「已搬运」角标 |
| 7 | 执行模型 | 前端驱动逐件调用，API 单件端点跑全流程（建品→下图→传图→挂标→上架），顺序执行天然限速 |
| 8 | 失败处理 | 自动 `deleteArray` 清理半成品，记录标「失败（已清理）」，重试 = 全新流程 |
| 9 | 视频商品 | 明确不支持，浏览页置灰标记，单件直接报错 |
| 10 | 去重 | 已有成功记录时拦截提示（显示历史），留「仍然搬运」强制口子 |
| 11 | 源店铺 | 独立表 `source_shops`，首次浏览即存（调 `myStoreInfoV2` 顺手拿店名头像），按最近使用排序 |

## 数据模型（D1，三处迁移：`schema.sql` / `local-db.ts` / `migrations/`）

```sql
-- 源店铺：浏览过就存
CREATE TABLE IF NOT EXISTS source_shops (
  uid TEXT PRIMARY KEY,
  name TEXT NOT NULL,          -- myStoreInfoV2 → data.user.nickName
  icon_url TEXT,
  last_used_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

-- 搬运记录：一件一条
CREATE TABLE IF NOT EXISTS transfer_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_code TEXT NOT NULL,   -- 源商品 10 位数字 code
  source_uid TEXT NOT NULL,    -- 关联 source_shops.uid
  new_pid TEXT,                -- yxcapp 商品 uuid（addProduct 成功后回填）
  new_code TEXT,               -- yxcapp 10 位数字编码
  price INTEGER NOT NULL,      -- 实际搬运价（gVos[0].specGoodsPrice 落库值）
  labels TEXT NOT NULL DEFAULT '[]',  -- 本次挂的 label_id 数组 JSON
  status TEXT NOT NULL,        -- pending / success / failed_cleaned
  error TEXT,                  -- 失败原因
  created_at INTEGER NOT NULL,
  UNIQUE(source_code)          -- 去重依据；强制重搬复用同一条记录（覆盖更新）
);
```

累计搬运数从 `transfer_records` 聚合，不冗余存店铺表。

## API 设计（`packages/api/src/routes/transfer.ts`）

全部走既有 JWT auth 中间件。vendor 加解密助手进 `packages/api/src/utils/wxt.ts`（AES-128-ECB，key 与现有 `decryptToObject` 一致，补一个 encrypt 方向）。

| 端点 | 作用 |
|---|---|
| `GET /transfer/shops` | 源店铺列表（按 last_used_at 倒序，带各店搬运成功数） |
| `GET /transfer/source/list?uid=&page=&keyword=` | 代查 gxhy1688 商品列表（加密请求体 `{keyWord,pageIndex,pageSize,uid,labels:[],type:0,returnCount:1}`），响应附「已搬运」标记（join transfer_records）+ 视频标记 |
| `GET /transfer/source/detail?code=` | 代查 `productPrivateDetailsV2?pid=<code>`，同样附标记 |
| `GET /transfer/labels` | 自己账号标签（代查 `getUserlabelsWithProduct {uid}`，硬编码 uid） |
| `POST /transfer` | **单件搬运**，body `{source_uid, source_code, price, labels: string[], description, force?}`。服务端全流程：查重（有成功记录且非 force → 409 带历史）→ 建 `pending` 记录 → addProduct → 逐图下图/传图 → 挂标签（`addPersonProductsWithLabel`）→ `updateStatus` 上架 → 记录置 `success`；任一步失败 → `deleteArray` 清理 → 记录置 `failed_cleaned` + error |
| `DELETE /transfer/shops/:uid` | 从店铺列表移除（记录保留） |

图片上限 9 张（vendor 约束）：源图超过时只搬运前 9 张（`TRANSFER_MAX_PICS`），不再拒收；单件最多约 22 个子请求，Cloudflare 50 上限内。

## 页面设计（`packages/web/src/pages/transfer/`，顶级路由 `/transfer`）

按目录规范独立文件夹，组件就近拆分：

```
transfer/
├── index.tsx
├── Transfer.tsx            # 入口：店铺选择（最近列表 + 新增 uid/链接输入）
├── components/
│   ├── ShopPicker.tsx      # 历史店铺卡片列表 + 新店铺输入
│   ├── SourceProductGrid.tsx  # 商品网格（图、价、已搬运角标、视频置灰、多选）
│   ├── TransferDialog.tsx  # 单件/批量搬运参数弹窗（复用 ui/Modal）
│   └── TransferQueue.tsx   # 逐件执行进度（每件状态：排队/进行中/成功/失败）
```

流程：选店（或粘链接直接进单件弹窗）→ 浏览（关键词搜索）→ 勾选 → 弹窗定价格策略与标签 → 清单确认 → 队列逐件调 `POST /transfer`，进度实时刷新 → 失败件可单点重试。

## 明确不做（本期）

- authorizeV2 自动续会话（未实测；Cookie 过期仍靠改代码）
- 视频商品搬运（契约未实测，置灰报错）
- 续传式重试（失败即清理重头再来）
- 复杂定价规则（折扣率/统一价/尾数取整）

## 风险记录

- 硬编码 Cookie 过期 → 搬运/相册/标签页一起失效，改 `products.ts`/`transfer.ts` 常量恢复
- 源站限流：顺序执行 + 前端逐件调用已天然限速；如遇「服务器繁忙」在图与图之间加延迟
- authorizeV2 未验证、视频契约未验证——都不在本期路径上
