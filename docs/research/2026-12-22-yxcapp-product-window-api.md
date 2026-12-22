# yxcapp.cn 商品「加入橱窗」功能接口调研

> 调研日期：2026-12-22
> 目标页面：https://pc.yxcapp.cn/#/productMgmt（商品管理）及关联的 `/productWindows`、`/productWindows2`、`/shopWindow`
> 方法：webpack 产物静态分析（`app.js` / `productMgmt.min.js` / `productWindows.min.js` / `shopWindow.min.js`）+ 匿名端点探针 + 本地旧会话只读探测（会话已失效）
> 结论可信度：前端入口、字段、校验与提交体来自源码逐行核对；端点存在性与未登录行为已做匿名实测；**成功响应结构、`id`/`pid` 的服务端语义、真实写入尚未实测**（见 §5）

## 1. 摘要

PC 端「加入橱窗」不是直接改商品字段，而是向 **`POST /display/searchApply.action`** 提交一条商品橱窗展示申请（审核制），重新提交/编辑走 **`POST /display/updateSearchApply.action`**；两者复用现有 yxcapp Cookie 会话和 `application/wxt` 响应解密体系，前端没有批量加入橱窗入口。

关键接口：

| 能力 | Method | URL | 说明 |
|---|---|---|---|
| 加入橱窗（新申请） | POST | `/display/searchApply.action` | JSON body；成功 toast「添加成功」并刷新列表 |
| 重新提交/编辑申请 | POST | `/display/updateSearchApply.action` | JSON body；被拒后「重新提交」或橱窗管理「编辑」 |
| 被拒申请回填 | GET | `/display/searchApplyDetails.action?pid=<pid>` | 仅 `displayState=5` 时调用 |
| 商品列表（带橱窗筛选） | POST | `/personProduct/getPersonProductByLabelAndKeyword.action` | body 含 `noDisplay`；行内含 `displayState`、`marketProductVO` |
| 橱窗申请列表 | GET | `/display/mySearchApplyList.action?review=&state=&index=&bindSUid=` | 橱窗管理/帮上橱窗管理表格 |
| 橱窗上下架 | POST | `/display/searchApplyUpDawn.action?id=<id[,id...]>&state=1|0` | **支持批量**（逗号分隔 id） |
| 删除橱窗申请记录 | POST | `/display/searchApplyDel.action?id=<id>` | 单条 |
| 刷新申请 | POST | `/display/refreshSearchApplyV1.action` | body `{id}` |
| 已上架品牌统计 | POST | `/display/getSearchApplayBrandStatis.action` | body `{pageIndex}`，每页 30 |
| 绑定商家列表（帮上橱窗） | GET | `/display/getBindUsers.action` | 返回 `{id, nickName}[]` |
| 字典：分类/人群/服务/时效 | GET | `https://gz.aliyizhan.com/marketTypeStore/getAllTypeAndCrowdAttr` | 同发布/编辑链路 |
| 字典：品牌 | GET | `https://gz.aliyizhan.com/marketTypeStore/getAllBrandUnLogin` | 品牌 id/name |
| 一键录入关键词规则 | GET | `https://gz.aliyizhan.com/emoji/getEmoji.action?type=1` | 正则去除品牌/价格等 |

## 2. 前端入口与交互流程

### 2.1 页面、chunk 与菜单

- 站点为 Vue2 + Element UI 的 webpack 多 chunk SPA；路由定义在 `app.js`：
  - `/productMgmt` → chunk 4 `productMgmt.min.js`（模块 411）
  - `/productWindows`（橱窗管理）→ chunk 0 `productWindows.min.js`（模块 414 → 组件 741 / render 908）
  - `/productWindows2`（帮上橱窗管理）→ 同 chunk 0（模块 413 → 组件 740 / render 930）
  - `/shopWindow`（帮上橱窗）→ chunk 3 `shopWindow.min.js`（模块 419）
- 左侧菜单包含「橱窗管理」「帮上橱窗」「帮上橱窗管理」，用 `v-show="pd"` 控制；`pd` 在 `myStoreInfo.action` 请求成功后置 `true`（`app.js` Navigation mounted）。
- 商品管理页的「加入橱窗」按钮和「橱窗类型」筛选额外要求：
  `localStorage.isStoreData` 解析出的 `marketSource || wsSource` 为真（市场源 / 微商源账号）。

### 2.2 商品管理页「加入橱窗」入口

列表请求（`productMgmt.min.js` `handleSearchPro`，POST）：

```jsonc
{
  "pageSize": 15,
  "uid": "<params.uid，初始为空字符串>",
  "labelId": [],
  "endTime": "",
  "holder": "<sessionStorage.userInfo.id>",
  "code": "",
  "keyword": "<typedInfo>",
  "type": 0,
  "startTime": "",
  "pageIndex": 0,
  "state": "<goodsType 映射：全部->\"\"，所有人可见->1，仅自己可见->0>",
  "noDisplay": "<noDisplay 值>",
  "sortType": "",
  "orderBy": 1
}
```

同时并行请求 `POST /personProduct/totalPersonProductByLabelAndKeyword.action`（同 body）取 `data.total`。

筛选「请选择橱窗类型」仅市场源/微商源账号显示，绑定 `noDisplay`，选项（`noDisplay_list`）：

| 标签 | value |
|---|---|
| 未上橱窗 | `1` |
| 已上橱窗 | `0` |
| 全部 | `2` |

- `noDisplay` 默认 `""`（未选择，服务端通常按全部处理）。
- 该 `el-select` 与「所有人可见/仅自己可见」共用 `goodsTypeChange`；`goodsTypeChange` 会重置 `params.pageIndex=1` 并重新查询，但 `handleSearchPro` 实际发送的 `state` 取自 `goodsType`，`params.state` 未进入请求体（源码细节）。

列表行状态文案（模板 `displayState`）：

| displayState | 文案 | 含义（按页面/枚举命名） |
|---|---|---|
| 0 | 都没加入 | 未加入任何橱窗 |
| 1 | 全平台 | 已加入全部平台 |
| 2 | 共享 | 已加入共享货源 |
| 3 | 微商 | 已加入微商好货源 |
| 4 | 审核中 | 申请审核中 |
| 5 | 审核被拒 | 申请被拒，可重新提交 |

操作列按钮出现条件（模板）：

```text
displayState ∉ {1,2,3,4,5}（即 0）
AND pics.picList.length > 4
AND (info_user.marketSource || info_user.wsSource)
  => 显示「加入橱窗」按钮，点击 addClick(row, index)

displayState == 4 => 显示「审核中」按钮（无点击事件，不可操作）
displayState == 5 => 显示「重新提交」按钮，点击 addClick(row, index)
```

- 商品图片必须 **至少 5 张**（`picList.length > 4`）才出现「加入橱窗」入口。
- `addClick` 记录 `goodsId = row.id`、`goodsPid = row.pid`；若 `displayState == 5`，置 `displayState_pd=0` 并 `GET /display/searchApplyDetails.action?pid=` + `row.pid` 回填被拒表单；否则 `displayState_pd=1`（新申请），清空关键词/字数为 0。
- 最后读取 `row.marketProductVO.term` 和 `row.marketProductVO.serviceId` 预填发货时效/售后服务，打开「加入橱窗」`el-dialog`。
- 关闭弹窗 `handleClose`：仅当 `displayState_pd != 1` 时清空关键词、平台、售后、类型、属性、品牌、人群、goodsId/goodsPid 等字段；新申请分支不重置（部分字段会保留上次选择，即页面上的隐性“按记忆”）。

### 2.3 弹窗字段（`/productMgmt` 的「加入橱窗」dialog）

dialog 标题「加入橱窗」，宽 50%，`modal:false`。表单 `label-width:80px`。

| 界面标签 | 模型字段 | 控件/默认值 | 选项来源 | 校验/提交说明 |
|---|---|---|---|---|
| 拒绝原因 | `searchApplyMsg` | 仅 `displayState_pd != 1`（重新提交）时显示，红色文本 | `row.searchApplyMsg` 或详情 | 不提交 |
| 关键词 | `keywordValue` | `el-input type=textarea`，新申请默认 `""`，`realLength=0`；被拒申请由详情 `title` 回填 | 手填；「一键录入关键词」用 `row.description` 经 `getEmoji.action` 去品牌/价格后写入并更新 `realLength` | 必填；`realLength > 200` 报「关键词不能超过200字」；`realLength` 按 ASCII 0.5、其他字符 1 计；提交为 `title` |
| 适用人群 | `peopleValue` | `el-select`，默认 `""`；被拒由详情 `crow` 回填 | `peopleList` 固定枚举 | 必填；提交为 `crow` |
| 售后服务 | `afterSaleValue` | `el-select`，默认 `""`；打开时由 `row.marketProductVO.serviceId + ""` 预填（被拒分支随后会被该值覆盖详情 `serviceId`） | `getAllTypeAndCrowdAttr` 的 `data.service`：`{id, description}` | 必填；提交为 `serviceId` |
| 品牌 | `brandValue` | `el-select filterable`，默认 `""`；被拒由详情 `brand` 回填 | `getAllBrandUnLogin` 的 `[{id,name}]`；分组「上次选择」（`localStorage.brandList`，最多 6 条去重）+「全部品牌」 | 必填；提交为 `brand`（品牌 id） |
| 发货时效 | `term` | `el-select`，默认 `""`；打开时由 `row.marketProductVO.term` 预填 | `getAllTypeAndCrowdAttr` 的 `data.term`：`{id, description}` | 必填；提交为 `term` |
| 商品类型 | `typeValue` | `el-cascader`，默认 `""`；被拒由详情 `[String(bType), mType, sType]` 回填 | `getAllTypeAndCrowdAttr` 的 `data.type` 三层级联（typeId / partsId / categoryId）；`handleChange` 取所选分类的 `threeList` 生成特殊属性 | 提交拆为 `bType = Number(typeValue[0]) || null`、`mType = typeValue[1] || null`、`sType = typeValue[2] || null`。注意：商品管理页新申请分支**未单独校验 `typeValue` 必填**，仅在 `specialList_pd==1` 时校验属性 |
| `<属性名>属性`（动态） | `specialList[i].attributeValue` | 每个分类属性一个 `el-select`，选项 `attr.options`（数组或 JSON 字符串）；`key = attr.id` | `getAllTypeAndCrowdAttr` 分类的 `attributes` | 当 `specialList_pd==1` 时逐项必填；提交前组装为 `[{ "<attrId>": "<attributeValue>" }, ...]`，序列化为 `attribute` 字符串 |
| 平台/来源（无界面控件） | `platformValue` | 默认 `0`；被拒申请由详情 `sourceType` 映射回 `platformList` | `platformList`：`0=共享货源`、`1=微商好货源`、`2=全部加入` | 提交为 `sourceType`；商品管理页新申请固定发 `0`，因为弹窗没有平台选择控件 |

### 2.4 校验顺序与提交体组装

`productMgmt` 的 `onSubmit` 校验顺序（完全按源码）：

1. `realLength > 200` →「关键词不能超过200字」
2. `keywordValue` 为空 →「请填写关键词」
3. `peopleValue` 为空 →「请选择试用人群」（站点原文如此，实际为适用人群）
4. `afterSaleValue` 为空 →「请选择售后服务」
5. `brandValue` 为空 →「请选择品牌」
6. 若 `specialList_pd == 1`：
   - `specialList.length == 0` →「请选择商品类型」
   - 每个 `specialList[i].attributeValue` 为空 →「请选择 + 属性名」
7. `term` 为空 →「请选择发货时效」
8. 根据 `displayState_pd` 分支提交（见下）

**分支 A：新申请（`displayState_pd == 1`）→ `POST /display/searchApply.action`**

```jsonc
{
  "title": "<keywordValue>",
  "attribute": "[{\"<attrId>\":\"<attributeValue>\"}]",  // JSON.stringify(mainArr)
  "bType": 1,                 // Number(typeValue[0]) || null
  "mType": "<partsId|null>",
  "sType": "<categoryId|null>",
  "brand": "<brand id>",
  "crow": 4,                  // 1男士/2女士/3儿童/4通用
  "serviceId": "<service id>",
  "sourceType": 0,            // this.platformValue，默认 0=共享货源
  "pid": "<goodsId，即 row.id>",
  "term": "<term id>"
}
```

**分支 B：重新提交 / 编辑（`displayState_pd == 0`）→ `POST /display/updateSearchApply.action`**

```jsonc
{
  "title": "<keywordValue>",
  "attribute": "<JSON.stringify(newWord)>",   // 见下方注意
  "bType": null,
  "mType": "..." ,
  "sType": "...",
  "brand": "<brand id>",
  "crow": 4,
  "id": "<goodsId，即 row.id>",
  "sourceType": 0,
  "pid": "<goodsPid，即 row.pid>",
  "serviceId": "<service id>"
}
```

> ⚠️ 源码/缺陷提示：重新提交分支使用的是未在组件 `data` 中声明、也未赋值的标识符 `newWord`（`attribute: JSON.stringify(newWord)`），而不是 `mainArr`。无同名全局变量时会抛 `ReferenceError`，导致「重新提交」无法提交；预期语义应为特殊属性数组。此点需登录态复测确认。改价 / 编辑参考 `productWindows` 的同一分支也重置了 `this.newWord=[]`，同样未声明。

### 2.5 成功后的状态变化与列表刷新

- 新申请成功：`$message` toast「添加成功」→ `dialogVisible=false` → `handleSearchPro()` 重新拉当前页列表（`displayState` 由服务端新值决定，通常变为 4 审核中）。
- 重新提交/编辑成功：`dialogVisible=false` → `handleSearchPro()` 刷新；分支内同时清空部分表单字段，无 toast。
- 失败：`postResponse` 的 error callback 为空，走全局错误弹窗（含中文 `msg` 透传，否则显示「服务器繁忙,请稍后重试!」）；`U1008` 触发静默续权，不关闭 dialog。
- 帮上橱窗页 `/shopWindow` 新申请成功后，不会重新请求列表，而是本地把 `sellingPoducts` 中 `goodsId == row.id` 的行 `displayState` 直接改为 `2`（共享）。

### 2.6 关联页面与相邻能力

#### 橱窗管理 `/productWindows`（模块 741 + render 908）

- 顶部 `el-radio-group` 绑定 `radio1`，切换时设置 `review` / `state` 并请求 `GET /display/mySearchApplyList.action?review=&state=&index=&bindSUid=`：

| radio1 | 标签 | review | state |
|---|---|---|---|
| `"0"` | 已上架 | 1 | 1 |
| `"1"` | 审核中 | 0 | 0 |
| `"2"` | 未通过 | 2 | 0 |
| `"3"` | 已下架 | 1 | 0 |

- 响应：`data.list` 为行数组；`data.rows[radio1].value` 为当前 tab 总数；分页 `rows=30`，`index=pageIndex-1`，`bindSUid` 通常为空。
- 行状态列：`review`：`1=审核通过`、`2=拒绝`、其他`=审核中`；`state`：`1=已上架`、`0=未上架`。
- 操作：`刷新`（仅 state=1 显示，`POST /display/refreshSearchApplyV1.action {id}`）；`上架/下架`（`review==1` 显示，`POST /display/searchApplyUpDawn.action?id=<id>&state=1|0`）；`编辑`（非「已上架」tab 显示，打开标题为「加入橱窗」的 dialog，`handleClick` 用行数据回填，提交 `updateSearchApply`）；`删除`（`confirm` 后 `POST /display/searchApplyDel.action?id=<id>`）。
- 底部「批量上架商品」「批量下架商品」：把选中行 id 用逗号拼接后调 `searchApplyUpDawn.action?id=a,b,c&state=1|0`，body `{}`。
- 「已上架品牌统计」按钮：`POST /display/getSearchApplayBrandStatis.action {pageIndex: pageIndex2 - 1}`，响应 `data.rows`（`{name, num, superNum, ...}`）与 `data.num`；弹窗表格列：品牌名、上架商品数量、超级橱窗数量，每页 30。

#### 帮上橱窗管理 `/productWindows2`（模块 740 + render 930）

- 顶部比 `/productWindows` 多一个绑定商家 `el-select`，绑定 `bindSUid`，选项来自 `GET /display/getBindUsers.action`（`data` 为 `[{id, nickName}]`）；其余列表 tab、编辑、删除、批量上下架、刷新逻辑与 `/productWindows` 基本一致。
- `onSubmit` 走 `updateSearchApply`，额外带 `bindSUid: this.bindSUid`、`term: this.term`、`sourceType: 0`；`handleClick` 用行数据回填（`productDetailsVO.description`、`attribute`、`sType`、`serviceId`、`id`、`pid`、`bType`、`mType`、`sourceType`、`brand`、`crow`、`title`、`term`）。

#### 帮上橱窗 `/shopWindow`（模块 419）

- 顶部选择「商家」（`goodsType`，同样来自 `getBindUsers`）、「橱窗状态」（`goodsListValue`：`2=全部`、`1=未加橱窗`、`0=已加橱窗`，默认 `"2"`）、日期范围、关键词、图片搜索、`el-switch`「按记忆 / 按商品」（`xz_type`，默认 `true` 即按记忆）。
- 列表请求同样走 `POST /personProduct/getPersonProductByLabelAndKeyword.action`，body 带 `bindSUid: this.goodsType`、`noDisplay: this.goodsListValue`（字符串 `"2"/"1"/"0"`）及时间参数。
- 操作列「加入橱窗」条件与商品管理页相同（`displayState==0` 且 `pics.picList.length > 4`），**没有额外的 marketSource/wsSource 判断**；`displayState==5` 为「重新提交」；`displayState==4` 为「审核中」。
- 弹窗字段与 §2.3 基本一致，但：
  - 新申请提交体额外带 `bindSUid: this.goodsType`（被帮商家 id）；
  - 重新提交分支带 `bindSUid`，不带 `term`；
  - `xz_type == false`（按商品）时，才会用 `row.marketProductVO.serviceId/term` 覆盖售后/时效；`xz_type == true`（按记忆）时保留上一次选择。
- 成功后将对应行本地 `displayState=2`。

#### 是否可批量

| 能力 | 是否批量 | 依据 |
|---|---|---|
| 加入橱窗（`searchApply.action`） | **否**，前端逐条弹窗加入 | 无多选入口；每次只取单行 `row.id` |
| 重新提交/编辑（`updateSearchApply.action`） | 否 | 单行操作 |
| 橱窗上架/下架（`searchApplyUpDawn.action`） | **是** | 管理页批量按钮用逗号拼接 id |
| 删除橱窗申请（`searchApplyDel.action`） | 否（前端单条） | `deleteClick` 单行 id |
| 刷新（`refreshSearchApplyV1.action`） | 否 | 单条 `id` |

## 3. 接口契约

### 3.1 请求封装、鉴权与响应

- API 基址 `https://yxcapp.cn`，全部 `.action` 后缀。`app.js` 中 axios 请求拦截器统一 `withCredentials = true`。
- **鉴权靠 Cookie 会话（JSESSIONID）**，没有 Bearer token；本组 `/display/*` 与列表接口源码均未传 `authorizedCode`，也未在 URL 追加 `marketCode=gz`（与 `loginAuto` / `updateByAlbum` 等带 `marketCode` 的接口不同）。
- 会话失效：明文 `{"code":"U1008","msg":"没有登录或登陆超时，请重新登录！","success":false,"encrypt":false}`；前端 `postResponse`/`getResponse` 会调用 `l()`：`POST /user/V2/authorizeV2.action {uid, authorizedCode}`（`uid`、`authorizedCode` 取自 `sessionStorage.userInfo`）。`authorizedCode` 不参与本组业务请求。
- 响应拦截器对**字符串响应体**统一按 AES-128-ECB、key `wxtdefgabcdawn12` 解密后 `JSON.parse`；非字符串直接使用。即成功响应可能是 `Content-Type: application/wxt` 的 base64 整包密文，也可能是 `application/json` 明文，后端代理需双分支解析。
- 统一信封：`{ success: boolean, code?: string|null, msg?: string|null, data?: any, encrypt?: boolean }`。
- 未登录探针响应头示例：`Content-Type: application/json;charset=UTF-8`，`Access-Control-Allow-Origin: https://gz.aliyizhan.com`，`Access-Control-Allow-Credentials: true`，并下发 `Set-Cookie: JSESSIONID=...; Domain=yxcapp.cn; Path=/; Secure`。
- 通用错误码：`U1008` 未登录/会话超时；`506`、`S1001` 不在前端弹窗中提示；其他 `success:false` 时中文 `msg` 直接弹出，否则用兜底文案「服务器繁忙,请稍后重试!」。限流文案通常为「服务器繁忙，请稍后再试！\nTraceID：...」。

### 3.2 加入橱窗（新申请）

```http
POST https://yxcapp.cn/display/searchApply.action
Content-Type: application/json;charset=UTF-8
Cookie: JSESSIONID=***
Origin: https://pc.yxcapp.cn
Referer: https://pc.yxcapp.cn/
```

请求体（商品管理页，新申请）：

```jsonc
{
  "title": "商品标题关键词",
  "attribute": "[{\"attrId1\":\"属性值A\"}]",
  "bType": 1,
  "mType": "partsId",
  "sType": "categoryId",
  "brand": "brandId",
  "crow": 4,
  "serviceId": "1",
  "sourceType": 0,
  "pid": "<商品行 id>",
  "term": "1"
}
```

字段说明：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `title` | string | 是 | 关键词/标题，长度按 ASCII 0.5、中文 1 计 ≤ 200 |
| `attribute` | string(JSON) | 视分类 | 特殊属性数组的 JSON 字符串：`[{"<attrId>":"<value>"}]`，无属性可为 `"[]"` |
| `bType` | number/null | 否（业务上通常需要） | 一级商品类型 id，`Number(typeValue[0])` 为 0 时转 `null` |
| `mType` | string/null | 否 | 二级 partsId |
| `sType` | string/null | 否 | 三级 categoryId |
| `brand` | string | 是 | 品牌 id（来自 `getAllBrandUnLogin`） |
| `crow` | number | 是 | 适用人群 id：1 男士、2 女士、3 儿童、4 通用 |
| `serviceId` | string | 是 | 售后服务 id（来自 `data.service`） |
| `sourceType` | number | 是 | 来源/平台：0 共享货源、1 微商好货源、2 全部加入；商品管理页弹窗无选择控件，实际固定 0 |
| `pid` | string | 是 | 源码取 `goodsId = row.id`（见 §5 待确认） |
| `term` | string | 是 | 发货时效 id（来自 `data.term`） |
| `bindSUid` | string | 帮上橱窗场景 | 仅 `/shopWindow` 新申请携带，值为所选绑定商家 id |

响应：前端仅判断 `success`；成功时 toast「添加成功」并按上述规则刷新。**成功响应的 `data` 结构未在源码中使用，待登录态实测。** 失败返回统一信封，未登录为 `U1008`。

### 3.3 重新提交 / 编辑申请

```http
POST https://yxcapp.cn/display/updateSearchApply.action
Content-Type: application/json;charset=UTF-8
Cookie: JSESSIONID=***
```

商品管理页重新提交（`displayState==5`）请求体：

```jsonc
{
  "title": "商品标题关键词",
  "attribute": "[]",          // 源码变量 newWord，详见 §2.4 缺陷提示
  "bType": null,
  "mType": "partsId",
  "sType": "categoryId",
  "brand": "brandId",
  "crow": 4,
  "id": "<商品行 id>",
  "sourceType": 0,
  "pid": "<商品行 pid>",
  "serviceId": "1"
}
```

| 调用方 | 额外/差异字段 |
|---|---|
| 商品管理页 `/productMgmt` | 不带 `term`、不带 `bindSUid` |
| 帮上橱窗 `/shopWindow` | 带 `bindSUid: goodsType`，不带 `term` |
| 橱窗管理 `/productWindows`、帮上橱窗管理 `/productWindows2` | 带 `term: this.term`、`bindSUid: this.bindSUid`；无 `newWord` 赋值时 `attribute` 仍为 `[]`/异常 |

响应：`success` 为真即关闭弹窗并刷新列表（管理页再调 `getShopWindowsList`）。

### 3.4 被拒申请回填

```http
GET https://yxcapp.cn/display/searchApplyDetails.action?pid=<row.pid>
Cookie: JSESSIONID=***
```

返回 `data` 字段（按 `addClick` 读取顺序）：

| 字段 | 用途 |
|---|---|
| `attribute` | JSON 字符串，属性 id/值数组；回填 `specialList` 的 `attributeValue` |
| `sType` | 匹配分类三级 id，重建可选属性列表 |
| `serviceId` | 回填售后服务（商品管理页随后会被 `marketProductVO.serviceId` 覆盖） |
| `bType`、`mType` | 回填 `typeValue` 前两级 |
| `sourceType` | 回填 `platformValue`（映射 `platformList` 下标） |
| `brand` | 回填品牌 |
| `crow` | 回填人群 |
| `title` | 回填关键词 |

### 3.5 列表与橱窗管理端点

**商品列表（含橱窗状态）**

```http
POST https://yxcapp.cn/personProduct/getPersonProductByLabelAndKeyword.action
Content-Type: application/json;charset=UTF-8
Cookie: JSESSIONID=***
```

body 见 §2.2；`noDisplay` 为 `""` / `0` / `1` / `2`，`holder` 为账号 uid，`uid` 源码中为 `params.uid`（初始空）。

行内与橱窗功能相关的关键字段（来自源码读取，实际行约 70 字段）：

| 字段 | 用途 |
|---|---|
| `id` | 商品行 id；新申请作为 `pid`，编辑作为 `id` |
| `pid` | 被拒详情请求 `?pid=`；编辑作为 `pid` |
| `displayState` | 0 未加入 / 1 全平台 / 2 共享 / 3 微商 / 4 审核中 / 5 审核被拒 |
| `marketProductVO.term` | 发货时效预填 |
| `marketProductVO.serviceId` | 售后服务预填 |
| `searchApplyMsg` | 被拒原因（`displayState==5`） |
| `pics.picList` | 图片数组；`length > 4` 才允许加入橱窗 |
| `description` / `title` | 关键词一键录入来源 |
| `sourceDesc` / `address` | 列表「来源」列 |

**橱窗申请列表**

```http
GET https://yxcapp.cn/display/mySearchApplyList.action?review=<1|0|2>&state=<0|1>&index=<pageIndex-1>&bindSUid=<可选商家id>
Cookie: JSESSIONID=***
```

- `review`：`1=审核通过`，`0=审核中`，`2=未通过`；`state`：`1=上架`，`0=下架`；`index` 从 0 开始。
- 响应：`data.list`（申请行，行内含 `id`、`pid`、`title`、`state`、`review`、`productDetailsVO`（含 `code`、`description`、`pics.picList`）、`brandName`、`attribute`、`crowName` 等）；`data.rows[radio1].value` 为当前 tab 总数。

**橱窗上下架（支持批量）**

```http
POST https://yxcapp.cn/display/searchApplyUpDawn.action?id=<id[,id,id]>&state=1
Content-Type: application/json;charset=UTF-8
Cookie: JSESSIONID=***
Body: {}
```

- `id` 可为单条或逗号分隔多条；`state=1` 上架，`state=0` 下架。
- 响应 `success` 为真即可。

**删除申请记录**

```http
POST https://yxcapp.cn/display/searchApplyDel.action?id=<id>
Content-Type: application/json;charset=UTF-8
Cookie: JSESSIONID=***
Body: {}
```

**刷新申请**

```http
POST https://yxcapp.cn/display/refreshSearchApplyV1.action
Content-Type: application/json;charset=UTF-8
Cookie: JSESSIONID=***
Body: {"id":"<申请行 id>"}
```

**品牌统计（橱窗管理页）**

```http
POST https://yxcapp.cn/display/getSearchApplayBrandStatis.action
Content-Type: application/json;charset=UTF-8
Cookie: JSESSIONID=***
Body: {"pageIndex": 0}   // pageIndex 从 0 开始；前端 page-size=30
```

响应：`data.rows[]`（`name` 品牌名、`num` 上架商品数量、`superNum` 超级橱窗数量）；`data.num` 总数。

**绑定商家列表（帮上橱窗）**

```http
GET https://yxcapp.cn/display/getBindUsers.action
Cookie: JSESSIONID=***
```

响应：`data` 为 `[{ id, nickName }]`。

### 3.6 字典端点（非 `/display`，但弹窗依赖）

| 端点 | 方法 | 用途 |
|---|---|---|
| `https://gz.aliyizhan.com/marketTypeStore/getAllTypeAndCrowdAttr` | GET | `data.type`（三层分类+属性）、`data.service`（`{id,description}`）、`data.term`（`{id,description}`） |
| `https://gz.aliyizhan.com/marketTypeStore/getAllBrandUnLogin` | GET | `data` 数组 `{id, name}` |
| `https://gz.aliyizhan.com/emoji/getEmoji.action?type=1` | GET | `data` JSON，含 `brand`/`deletePriceRegex`/`priceRegex`/`marketType` 正则；一键录入关键词时用 `title`（商品 description）做替换 |

## 4. 枚举、状态语义、限制与注意事项

### 4.1 枚举

**displayState（商品行橱窗状态）**

| 值 | 页面文案 | 说明 |
|---|---|---|
| 0 | 都没加入 | 可点「加入橱窗」 |
| 1 | 全平台 | 已加入全部平台（推测与 sourceType=2 对应） |
| 2 | 共享 | 已加入共享货源（推测与 sourceType=0 对应） |
| 3 | 微商 | 已加入微商好货源（推测与 sourceType=1 对应） |
| 4 | 审核中 | 按钮置为不可操作 |
| 5 | 审核被拒 | 可点「重新提交」 |

**noDisplay（列表筛选）**

| 值 | 含义 |
|---|---|
| `""`（默认） | 未选择（通常等同全部） |
| `1` | 未上橱窗 |
| `0` | 已上橱窗 |
| `2` | 全部 |

**sourceType / platformList**

| 值 | label |
|---|---|
| 0 | 共享货源 |
| 1 | 微商好货源 |
| 2 | 全部加入 |

**crow（适用人群）**

| 值 | 含义 |
|---|---|
| 1 | 男士 |
| 2 | 女士 |
| 3 | 儿童 |
| 4 | 通用 |

**橱窗申请列表 `review` / `state`**：`review=0 审核中 / 1 通过 / 2 未通过`；`state=0 未上架 / 1 已上架`。

### 4.2 限制与注意事项

1. **入口条件**：商品管理页要求 `displayState==0`（重新提交为 5）、`pics.picList.length > 4`、账号 `marketSource || wsSource`（来自 `localStorage.isStoreData`）。少于 5 张图完全不显示按钮。
2. **审核制**：新申请后进入 `displayState=4`（审核中），不是即时生效；审核通过后才会变为 1/2/3。审核时长、是否人工审核未验证。
3. **单条提交**：前端无批量加入；批量再次提交/刷新/删除均无入口（只有橱窗上下架支持逗号批量）。
4. **字段强依赖**：`brand`、`crow`、`serviceId`、`term`、`title`、`pid` 必填；`attribute` 依赖所选分类的 `attributes`；类型/属性字典与品牌字典来自 `gz.aliyizhan.com`，与 yxcapp 共用 Cookie（参考既有调研）。
5. **被拒重新提交是更新而非新建**：`displayState_pd=0` 走 `updateSearchApply`，且需要 `id` 与 `pid`；该分支存在 `newWord` 未定义风险。
6. **`marketProductVO` 预填**：`addClick` 直接读取 `row.marketProductVO.term` / `.serviceId`，未做空值保护；若列表行缺该对象会前端报错。
7. **限流**：列表/聚合查询类端点在既有调研中已被证实会返回「服务器繁忙，请稍后再试！\nTraceID：...」；本组 `searchApply*` 写接口及 `mySearchApplyList` 的限流阈值未验证。建议批量场景串行 + 间隔，并把带 TraceID 的「服务器繁忙」视为可重试错误。
8. **方法约束**：`/display/refreshSearchApplyV1.action` 用 GET 匿名探测返回「服务器繁忙」+TraceID，POST 匿名返回 U1008；源码用 POST，后端必须用 POST。其余写接口源码均为 POST；`getBindUsers`、`mySearchApplyList`、`searchApplyDetails` 为 GET。
9. **Cookie**：所有 `/display/*` 端点匿名/过期 Cookie 均返回 U1008；本功能不需要 `authorizedCode`，但需要有效 JSESSIONID。
10. **`marketCode`**：本组 `/display/*` 源码路径不带 `marketCode=gz`；匿名探测带或不带均能到达登录校验（未验证登录态是否要求）。

## 5. 实测记录

### 已确认（2026-12-22，匿名探针 + 源码静态分析）

- [x] 路由/chunk：`/productMgmt` → chunk 4；`/productWindows`、`/productWindows2` → chunk 0（`productWindows.min.js`）；`/shopWindow` → chunk 3（`shopWindow.min.js`）；`/productWindows2` 模板实际为 `productWindows.min.js` 的模块 413/740/930（非 `productWindows2.min.js`，该 URL 404）。
- [x] 「加入橱窗」按钮出现条件（源码逐行）：`displayState` 不在 1..5、`pics.picList.length > 4`、`marketSource || wsSource`；「审核中」= displayState 4（无点击）；「重新提交」= displayState 5（调用 `addClick`）。
- [x] 弹窗字段、默认值、选项来源、校验顺序与 `searchApply.action` / `updateSearchApply.action` 请求体：见 §2.3、§2.4、§3.2、§3.3。
- [x] 成功处理：新申请 toast「添加成功」+ 关闭弹窗 + `handleSearchPro()` 刷新；重新提交关闭弹窗 + 刷新；帮上橱窗页本地将行 `displayState=2`。
- [x] 匿名探针（2026-12-22 11:47–11:50，不带 Cookie）：
  - `GET /display/getBindUsers.action` → 200，`application/json;charset=UTF-8`，`{"code":"U1008","msg":"没有登录或登陆超时，请重新登录！","success":false,"encrypt":false}`
  - `GET /display/mySearchApplyList.action?...` → 同上 U1008
  - `GET /display/searchApplyDetails.action?pid=0` → 同上 U1008
  - `POST /display/searchApply.action`（带 `{"title":"test"}`）→ 同上 U1008
  - `POST /display/updateSearchApply.action`、`POST /display/searchApplyUpDawn.action?id=0&state=0`、`POST /display/searchApplyDel.action?id=0`、`POST /display/getSearchApplayBrandStatis.action`、`POST /display/refreshSearchApplyV1.action` → 均 200 + U1008
  - `GET /display/refreshSearchApplyV1.action` → `{"msg":"服务器繁忙，请稍后再试！\nTraceID：...","success":false}`（方法不符/兜底错误，非限流结论）
- [x] 本地 D1 `account_credentials` 存在 yxcapp 的 JSESSIONID 与 holder 配置，但会话已过期：用该 Cookie 只读访问 `getBindUsers.action`、`mySearchApplyList.action` 均返回 U1008。**未执行任何写操作，未改动线上数据。**

### 未验证（需登录态或线上实测）

- [ ] `searchApply.action` 成功响应的 `data` 结构、实际返回的业务 code/msg；
- [ ] `row.id` 与 `row.pid` 的服务端语义：源码新建申请传 `pid: row.id`，重新提交/编辑传 `id: row.id, pid: row.pid`；详情查询用 `?pid=row.pid`。两者是否同一实体、是否服务端兼容，需要真实列表行核对；
- [ ] 新申请提交后 `displayState` 立即变为 4 还是存在延迟；审核通过后 `displayState` 对应 1/2/3 与 `sourceType` 的映射；
- [ ] `marketProductVO` 在自有商品列表行中是否总是存在；
- [ ] 被拒重新提交 `newWord` 是否在真实浏览器中存在同名全局变量（站点前端是否实际可用）；
- [ ] `mySearchApplyList` 各 tab 行字段、分页总数结构（仅从模板/源码得知 `data.list`、`data.rows[radio1].value`）；
- [ ] 各 `/display/*` 端点的实际限流阈值与响应密文/明文形态（成功响应可能是 `application/wxt`）；
- [ ] `searchApplyUpDawn.action` 批量 id 的服务端上限与部分失败语义；
- [ ] 帮上橱窗 `bindSUid` 与绑定商家关系的产生方式（`getBindUsers` 之外未看到绑定操作入口）。

### 推测（明确非实测）

- [推断] `displayState` 1/2/3 与 `sourceType` 0/1/2 的对应关系（来自 `platformList` 文案「共享货源/微商好货源/全部加入」与页面文案「共享/微商/全平台」的命名对应，未见服务端文档）。
- [推断] 「加入橱窗」没有批量端点；服务端可能允许单条幂等重复提交，但前端无此入口，需实测。
- [推断] 列表/写接口共享同一 IP 级限流；未纳入本轮探针验证。

## 6. 对接本项目的要点

### 6.1 现有可复用设施

- `packages/api/src/utils/credentials.ts`：`getYxcappCredentials` 返回 `{holder, cookie}`（`holder` 即 yxcapp 账号 uid，`cookie` 已 `normalizeCookie` 自动补 `JSESSIONID=`）。
- `packages/api/src/utils/yxcapp.ts`：`buildYxcappHeaders(cookie)` 已带 `Content-Type: application/json;charset=UTF-8`、`Origin/Referer`、浏览器 UA、Cookie；可直接用于 `/display/*`。
- `packages/api/src/utils/wxt.ts`：`WXT_KEY='wxtdefgabcdawn12'`、`decodeWxtResponse` 按 Content-Type 双分支解析（`application/wxt` AES-128-ECB 解密 / 其他直读 JSON），并检查 `success`；本组 `/display/*` 成功响应可能加密，**必须走 `decodeWxtResponse` 或等价逻辑，不能直接 `resp.json()`**。
- `packages/api/src/routes/products.ts` 的 `POST /daily` 已调用 `getPersonProductByLabelAndKeyword.action`，但当前请求体固定 `noDisplay: ""`，且行映射只取 `id/code/title/description/price/pics/shopCode/createdTime`，**未保留源站 `pid`、`displayState`、`marketProductVO`、`searchApplyMsg`**。

### 6.2 做「加入橱窗」后端代理需要的数据

1. **源站商品行定位信息**（从列表行或按 `code` 查询补取）：
   - `id`（新申请 `pid`）、`pid`（被拒详情/更新）、`code`（本地 products.sku 关联）；
   - `displayState`、`searchApplyMsg`、`marketProductVO.term/serviceId`、`pics.picList`（判断图片数 > 4）、`description`。
   - 当前本地 `products` 表只存 `sku=code` 与本地 uuid `id`，没有上游 `id/pid`；若要做真实加入，需：**方案 A** 在每日/按需拉取时把上游 `id/pid/displayState` 写入扩展字段或新表；**方案 B** 加购前按 `code` 重新调用列表接口（`code` 过滤）或单件接口补查（需验证单件接口是否返回 `displayState`/`marketProductVO`）。不建议猜测 `pid`。
2. **表单字典**（可缓存）：
   - `gz.aliyizhan.com/marketTypeStore/getAllTypeAndCrowdAttr`：`type`（分类树+属性）、`service`、`term`；
   - `gz.aliyizhan.com/marketTypeStore/getAllBrandUnLogin`：品牌列表；
   - 静态 `peopleList`（1-4）、`platformList`（0-2）。
3. **提交字段**：`title`（关键词，≤200 加权长度）、`brand`、`crow`、`serviceId`、`term`、`bType/mType/sType`、`attribute`（JSON 字符串）、`sourceType`（商品管理页固定 0）、`pid`（新申请取行 `id`）；重新提交另需 `id`、`pid`。
4. **账号资格**：当前 `getYxcappCredentials` 未存 `marketSource/wsSource`；商品管理页「加入橱窗」仅对市场源/微商源账号展示。后端要么保存该资格标记（登录/店铺信息阶段获得），要么不做前置拦截、由上游接口的 `success:false/msg` 决定并透传。

### 6.3 接口设计建议（若新增能力）

- 查询：复用或扩展 `POST /daily` 的列表请求，把 `noDisplay` 作为可选参数（`""`/`0`/`1`/`2`），并在 `DailyProduct` 增加 `displayState`、`searchApplyMsg`、`picsCount`、`marketProductVO` 等只读字段；前端据 `displayState==0 && picList.length>4` 决定是否显示按钮。
- 提交：后端暴露单条「加入橱窗」接口（不要设计批量，前端无批量入口且审核制不适合批量），内部顺序：
  1. 校验本地商品/源站行、图片数 > 4；
  2. 必要时补查上游行与字典；
  3. 调 `POST /display/searchApply.action`（或 `updateSearchApply.action` 处理被拒重提），用 Cookie + UA + `decodeWxtResponse`；
  4. 成功返回状态，失败透传 `msg`/TraceID；`U1008` 返回“会话失效需重新配置凭证”，不要当作普通业务错误。
- 写操作串行 + 间隔；不要在一次请求里并发打多个列表/写接口。优先用单件/列表单次返回结果做校验。
- 不要修改 `packages/` 业务代码或新增测试（本轮仅调研文档）。

### 6.4 关键约束与未闭环项

- **图片数 > 4** 是硬条件（源码 `pics.picList.length > 4`）；不足 5 张图即使用户是市场源也没有按钮。
- **审核制**：提交成功只是进入审核，`displayState=4`；项目若展示“已加入橱窗”需按 `displayState` 语义区分审核中/全平台/共享/微商/被拒。
- **单条**：无批量加入橱窗；`searchApplyUpDawn` 的批量仅用于已有申请上/下架。
- **`id`/`pid` 语义未闭环**：需对一个既有商品做只读列表/详情核对，再落地新申请 `pid` 取值。
- **重新提交前端变量缺陷**：`newWord` 未定义；后端若实现重新提交，应以 `attribute` 数组显式传入，不受站点前端缺陷影响，但需真实验证 `updateSearchApply` 对 `attribute` 的期望。
- **成功响应加密形态未知**：匿名错误为明文 JSON；登录态成功是否 `application/wxt` 需实测，解码层按双分支兼容。
- **帮上橱窗（代商家）** 与自有商品「加入橱窗」不同：需要 `bindSUid`（绑定商家 id），本项目当前无绑定商家数据，若只做自有商品可忽略该分支。

## 7. 附：产物文件与引用来源

### JS 产物

- `https://pc.yxcapp.cn/js/app.js`：路由、菜单、`postResponse/getResponse/newPostResponse/newGetResponse`、AES 解密拦截器、`U1008` 续权。
- `https://pc.yxcapp.cn/js/productMgmt.min.js`：商品管理页（模块 411），加入橱窗 dialog、`addClick`、`onSubmit`、`handleSearchPro`。
- `https://pc.yxcapp.cn/js/productWindows.min.js`：chunk 0，同时承载 `/productWindows`（模块 413→740→render 930）与 `/productWindows2`（模块 414→741→render 908）；`productWindows2.min.js` 不存在（404）。
- `https://pc.yxcapp.cn/js/shopWindow.min.js`：帮上橱窗页（模块 419）。
- `https://pc.yxcapp.cn/js/manifest.js`：chunk 映射：`0:productWindows, 2:Editedgoods, 3:shopWindow, 4:productMgmt`。

### 源码定位（minified 文件字节偏移，便于 grep）

- `productMgmt.min.js`
  - `displayState_pd:0` / `noDisplay_list`：约 154165 / 154214
  - `handleChange:function`（分类属性）/`onSubmit:function`（校验与提交）：约 158183 / 158627
  - `"/display/updateSearchApply.action"`：约 159594；`"/display/searchApply.action"`：约 160262
  - `handleSearchPro:function`：约 161231
  - `addClick:function`：约 172160；`"/display/searchApplyDetails.action"`：约 172450；`marketProductVO`：约 173482/173525
  - `goodsTypeChange:function`：约 174648
  - 按钮条件 `marketSource||`：约 216935（筛选项）与 221859（操作列）
  - `title:"加入橱窗"`：约 222828
- `productWindows.min.js`
  - `"/display/getBindUsers.action"`：约 6846/17423
  - `"/display/mySearchApplyList.action"`：约 9343/19811
  - `"/display/searchApplyUpDawn.action"`：约 10026/10622/11959/12133（740）与 20494/21090/22348/22522（741）
  - `"/display/updateSearchApply.action"`：约 13154/23565
  - `"/display/searchApplyDel.action"`：约 15329/25710
  - `"/display/refreshSearchApplyV1.action"`：约 8459/18927
  - `"/display/getSearchApplayBrandStatis.action"`：约 17221
  - `onSubmit:function`：约 12295/22684；`title:"加入橱窗"`：约 32883/40282
- `shopWindow.min.js`
  - `goodsListValue`：约 153156/161709；`displayState_pd:0`：约 154169
  - `"/display/getBindUsers.action"`：约 154721
  - `onSubmit:function`：约 158657；`updateSearchApply`：约 159666；`searchApply`：约 160319
  - `handleSearchPro:function`：约 161366（body 带 `bindSUid`、`noDisplay`）
  - `addClick:function`：约 172442；`searchApplyDetails`：约 172707；`marketProductVO`：约 173712/173750
  - `goodsTypeChange` / `goodsListChange`：约 174885 / 174961
  - `title:"加入橱窗"`：约 220673
- `app.js`
  - 请求封装与 `U1008` 续权、AES key `wxtdefgabcdawn12`、拦截器 `withCredentials`：约文件开头 1–130 行（格式化后）
  - 菜单与路由：`pd` 由 `myStoreInfo` 成功后置真；路由定义含 `/productWindows`、`/productWindows2`、`/shopWindow`。

### 既有调研链接

- [2026-12-15-yxcapp-product-upload-api.md](./2026-12-15-yxcapp-product-upload-api.md)（登录、Cookie、wxt 解密、authorizedCode、发布流水）
- [2026-12-16-yxcapp-product-edit-api.md](./2026-12-16-yxcapp-product-edit-api.md)（改价接口与限流记录）
- [2026-12-15-gxhy1688-shop-source-api.md](./2026-12-15-gxhy1688-shop-source-api.md)（图片/源站商品字段、会话互通）
- [2026-11-23-gxhy1688-image-search-api.md](./2026-11-23-gxhy1688-image-search-api.md)（商品行字段与 `id`/`pid` 观察）

### 本轮产物与清理

- 下载与美化的 JS 仅临时存放在 `/tmp/yxc`，分析完成后已清理；未写入任何项目业务文件（除本文档）。
- 未执行写操作、未提交 git；未在文档中记录任何真实 Cookie、手机号、密码或账号明文。
