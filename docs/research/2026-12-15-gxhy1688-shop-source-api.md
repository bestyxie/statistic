# gxhy1688.com 店铺页（搬图数据源）接口调研

> 调研日期：2026-12-15
> 目标页面：https://gxhy1688.com/Shopindex?uid=44c0ac3d612e4220b2507d91bd8c863d（看别人店铺）
> 方法：webpack 产物静态分析 + curl 加密重放实测（无登录态，全部端点匿名可用）
> 结论可信度：两个核心端点均已实测通过；参数语义来自源码逐行核对

## 1. 摘要

- 店铺页是 Vue2 SPA（`wxt_market`），**看店完全不需要登录**——商品列表、店铺信息、图片直链全部匿名可取
- **与 yxcapp 的关键差异：请求体也是加密的**。yxcapp PC 端发明文 JSON；这里的 `postResponse` 默认把 `JSON.stringify(params)` 先 AES-128-ECB 加密（key 同为 `wxtdefgabcdawn12`）再发，`Content-Type: application/wxt;charset=UTF-8`。响应仍是 base64 密文（同一 key 解密）
- 搬图所需数据一站式取齐：商品列表行自带 `pics.picList`（完整图片 URL 数组）、`description`、`price`、`pictureCount`——**不需要再调详情接口**

## 2. 页面结构（找代码的路径）

```html
<!-- HTML 是无引号属性压缩，grep 'src="' 会漏 -->
<script src=./vendor.32802404.js>   <!-- webpack runtime，2KB，含 chunk 文件名映射 -->
<script src=./app.32802404.js>      <!-- chunk 54，路由表；/shopindex 组件 vi 是懒加载 -->
```

`vendor.32802404.js` 里的 chunk 映射：`static/js/` + `{0:"vendor-async",1:"shopindex",...}` + `.min.32802404.js`。
`/shopindex` 路由 = `Promise.all([n.e(0),n.e(1)])` → 实际页面代码在 `static/js/shopindex.min.32802404.js`（154KB）。

请求封装在 app.js（`wt`=POST / `kt`=GET，全局 `postResponse`/`getResponse`）：

```js
// Lt：请求体加密   Dt：响应体解密（key 都是 wxtdefgabcdawn12，AES-ECB-PKCS7）
Lt(e) = AES.encrypt(JSON.stringify(e), key).toString()   // base64
// 默认分支：headers {Content-Type: application/wxt;charset=UTF-8}, body = Lt(params)
// 白名单（login/auth/搜索类）走明文 application/json
// 响应：Dt(body) 解密后同 yxcapp 信封 {success, code, msg, data}，U1008 触发重登
```

## 3. 核心端点（均已实测）

### 3.1 商品列表（搬图主数据源）

```
POST https://gxhy1688.com/personProduct/getPersonProductByType.action?marketCode=gz
Content-Type: application/wxt;charset=UTF-8
body = AES加密的:
{ "keyWord": "", "pageIndex": 0, "pageSize": 50,
  "uid": "<店铺uid，URL query 里那个>", "labels": [], "type": 0, "returnCount": 1 }
```

- 响应解密后 `data` **直接是数组**（无分页信封、无 total）
- 分页：`pageIndex` 从 0 递增，返回行数 < pageSize 即到底（实测 page0/page1 商品不同）
- 标签过滤（源码 `shoparchclick`）：`labels: ["<label_id>"], type: 1`。**传 label_id 而非标签名**（2026-12-15 实测纠偏：自己店铺传 `["3395367"]`+type:1 命中 41 件、与该标签实际商品数一致；传标签名返回 0）。label_id 来自 `myStoreInfoV2` 的 `userLabel` 列表
- 无需 Cookie；**必须带 User-Agent**（2026-12-15 线上纠偏：早前「curl 默认 UA 即可」的结论只对了一半——Cloudflare Worker 出站 fetch 默认**不带 UA**，gxhy1688 服务端对无 UA 请求直接 500，且响应头仍盖 `application/wxt`、正文却是明文错误 JSON，解密侧只能看到「Malformed UTF-8 data」。服务端代理必须显式带浏览器 UA，见 `wxt.ts` 的 `WXT_USER_AGENT`）

### 3.2 店铺信息

```
POST https://gxhy1688.com/myStore/myStoreInfoV2.action?marketCode=gz
body = AES加密的: { "userName": "<店铺uid>" }    // 注意字段名叫 userName，值传 uid
```

- `data.user`：店主资料（nickName、wxNumber、iconUrl…）。安全上验证过：`authorizedCode`/`sessionId`/`password` 均为 null，无泄露
- `data.userLabel`：标签筛选列表 `{label_id, label_name, label_url, sort, productCount}`——`productCount` 服务端全填 0，不可信

### 3.2.1 商品详情（单件）

```
GET https://gxhy1688.com/personProduct/productPrivateDetailsV2.action?pid=<数字code>
```

- 注意：query 参数名叫 `pid` 但**传的是 10 位数字 code**（详情页 URL `detailIndex?marketCode=gz&code=...` 里的 code），不是 uuid
- 响应 application/wxt 密文；解密后 `data.product` 字段与列表行同构（description/price/pictureCount/pics）
- `data` 还带店铺维度信息（archies/storeAppraise 等）
- 适用：只有商品链接没有店铺 uid 列表时按件取数；列表行本身已含全部搬图所需字段，多数情况无需此接口

### 3.3 图片直链

```
http://product.aliyizhan.com/person/{uid}/{pid}/{N}.jpg    N = 0..pictureCount-1
```

- 列表行 `pics.picList` 直接给全量 URL；实测 GET 200 无需任何头（无 Referer/Cookie 校验）
- 上传到 yxcapp 时文件名约定恰好也是 `"0.jpg","1.jpg"...`——**下载后按序号原名重传即可，无需改名**

## 4. 商品行关键字段（实测 50 行样本）

| 字段 | 示例 | 搬图用途 |
|---|---|---|
| `pid`/`id` | `"3ae23512e3eb4983971954bb868de4d9"` | 图片 URL 组成部分 |
| `code` | `"1259736886"` | 源站商品编码（可记进描述做溯源） |
| `title`/`description` | `"源头工厂直销…ZHL328888"` | 目标站 description 数据源（注意内含店主微信） |
| `price` | `888`（数字） | 目标站 price |
| `pictureCount` | `5`~`9` | 上传时的 pictureCount 参数、图片数 |
| `mediaType` | `0`（50 行全 0，无视频样本） | 目标站 mediaType |
| `pics.picList` | `[...0.jpg..4.jpg]` | 下载清单 |
| `labels`/`gVos` | `[]` | 该店未用 |
| `uploadAuthCode` | `null`（仅所有者自有列表返回） | 不需要——上传用自己 addProduct 返回的 code |
| `collectedCount`/`downloadedCount` | 数字 | 可做选品参考 |

## 5. 实测命令样板

加密助手（crypto-js 取自本仓库 `packages/api` 的 node_modules，加解密对称）：

```js
// wxt.js
const CryptoJS = require('<repo>/packages/api/node_modules/crypto-js')
const key = CryptoJS.enc.Utf8.parse('wxtdefgabcdawn12')
const opts = { mode: CryptoJS.mode.ECB, padding: CryptoJS.pad.Pkcs7 }
// enc：请求体加密
console.log(CryptoJS.AES.encrypt(CryptoJS.enc.Utf8.parse(JSON.stringify(params)), key, opts).toString())
// dec：响应体解密
console.log(CryptoJS.AES.decrypt(cipherBase64, key, opts).toString(CryptoJS.enc.Utf8))
```

```bash
BODY=$(node wxt.js enc '{"pageIndex":0,"pageSize":50,"uid":"...","keyWord":"","labels":[],"type":0,"returnCount":1}')
curl -s -X POST 'https://gxhy1688.com/personProduct/getPersonProductByType.action?marketCode=gz' \
  -H 'Content-Type: application/wxt;charset=UTF-8' --data-raw "$BODY"
# 响应密文存文件后 node wxt.js dec <file>
```

## 6. 搬图全链路设计（源 + 目标拼装）

输入只要一个源 uid，流程：

1. **列商品**：3.1 分页拉取（或翻到用户选中心仪商品）
2. **选品**：按 `code`/`pid` 定位行，取 `description`、`price`、`pictureCount`、`mediaType`、`pics.picList`
3. **下载**：并行 GET picList（无鉴权）
4. **发布到自己的账号**（yxcapp 契约见 [2026-12-15-yxcapp-product-upload-api.md](./2026-12-15-yxcapp-product-upload-api.md)，**全链路已实测**）：
   a. 登录态（JSESSIONID Cookie；生态互通，任一域登录即可；addProduct/updateStatus/delete 都要它）
   b. `POST /personProduct/V4/addProduct.action`：`{description, pictureCount:"<实际张数>", mediaType:"0", categoryId:"0", crowdId:"0", feeShopping:"1", state:"1", gVos:[{specName:"默认规格", specGoodsPrice:<源price>, specGoodsStorage:99}], labels:[], res, serviceId, term, tid, address}` → 拿 `pid` + `code`。**价格必须放 gVos[0].specGoodsPrice，顶层 price 不落库**
   c. 逐图 `POST https://yxcapp.cn/fileUpload/upload.action`：FormData `{file, name:"N.jpg", pid, authorizedCode:Base64(code), pc_private_product_flag:true}` + **JSESSIONID Cookie**（实测不带返回 U1008）
   d. `POST /personProduct/updateStatus.action {id: pid, status:"1"}` 上架——不调这步商品不出现在列表
   e. **挂标签必须走独立端点**：`POST /personProduct/addPersonProductsWithLabel.action`，body `{"label":["<label_id>"],"product":["<pid>"]}`（均为字符串数组）。addProduct/update.action 里带 `labels` 参数**不生效**（形状正确也不挂）。标签对象从 `getUserlabelsWithProduct {uid}` 取
   f. 出错清理：`POST /personProduct/deleteArray.action`，body 为 `["<pid>"]`
6. **售后/发货时效（serviceId/term）普通账号也生效**（2026-12-15 复测纠偏，推翻早前「仅市场源可用」的结论）：addProduct 带 `serviceId:"1", term:1` 成功建品后，`getPersonProductByType` 列表行回填 `serviceName:"7天可退换"`、`termName:"24小时内发货"`（本账号实测可见）。早前误判「落库为 null」的原因：验证用了详情接口 `productPrivateDetailsV2`，而该接口对**新建商品连 description 都不回填**（索引延迟 4 分钟以上），不能作为写后校验口径。选项字典：`GET gz.aliyizhan.com/marketTypeStore/getAllTypeAndCrowdAttr` → `data.service`（"7天可退换"=id "1"、"15天可退换"="5"、"定制款"="6"；"2"换款/"3"换码 hid=true 不暴露）/ `data.term`（"24小时内发货"=id 1、48小时=2、72小时=5、7天=3、15天=4）
7. **验证口径**：`getPersonProductByType` 列表和 `getPersonProduct {code}` 详情都**不回填 labels 投影**（全空，不代表没挂上）；验证标签要用 `POST /personProduct/getPersonProductByLabelV3WithTotal.action` `{pageSize, uid, labelId:["<id>"], holder:<uid>, type:0, pageIndex:0, state:"", startTime:"", endTime:"}`；`getUserlabelsWithProduct` 的 productCount 也不准（缓存）
8. **细节映射**：源 `title+description` → 目标 `description`（一处即可，目标站 title 由 description 生成）；源图片已是 960 压缩档，可直传；`res` 用源行 `res` 字段（如 `756x1270`）；源图可能有重复（实测一件 5 图商品 0-3.jpg 为同一张 md5，店主重复上传），忠实搬运即可

## 7. 待验证 / 风险

- [ ] `type` 字段语义（0=默认排序? 1=标签筛选时的取值，源码仅在 shoparchclick 里见赋 1）
- [ ] 视频商品行的 `pics` 结构（该店全是图片商品，无样本）
- [ ] 源站反爬：本轮 50 行/请求未触发限流；批量搬图时建议控制频率
- [ ] addProduct 全链路（写操作，需用户确认后用测试商品验证）
