# yxcapp.cn 发布商品功能接口调研

> 调研日期：2026-12-15
> 目标页面：https://pc.yxcapp.cn/#/productUpload（云相册 PC 端「发布商品」）
> 方法：webpack 产物静态分析（app.js / login.min.js / productUpload.min.js / vendor.js）+ 未登录探针
> 结论可信度：接口契约来自源码逐行核对；**未做登录态实测**（需账号，见文末「待验证」）

## 1. 摘要

- 站点是 Vue2 + Element UI 的 webpack 多 chunk SPA；`/productUpload` 路由对应 chunk `js/productUpload.min.js`（模块 412，组件名 `Upload`）
- API 基址 `https://yxcapp.cn`，全部 `.action` 后缀（Java 系）
- **认证靠 Cookie 会话**（axios `withCredentials: true`），无 token 头；会话失效返回 `code: "U1008"`，前端调 `/user/V2/authorizeV2.action` 用 `{uid, authorizedCode}` 静默续权
- **响应可能是 AES-128-ECB 加密的**：拦截器对 string 响应体用 key `wxtdefgabcdawn12` 解密后 JSON.parse——**与本项目 query-best-selling / lib/api.ts 用的 key 完全相同**，gxhy1688 / aliyizhan / yxcapp 是同一供应商生态
- 发布商品是**四步流水**：`V4/addProduct` 建商品拿 pid → 逐文件 `fileUpload/upload.action`（FormData，带 pid + authorizedCode）→ `verifyUpload` 查已传文件名实现断点续传/重试 → 全部完成后 `updateStatus` 上架

## 2. 请求封装

```js
// app.js（全局导出 postResponse / getResponse）
function postResponse(path, data, cb, errCb) {
  basePath = "https://yxcapp.cn"          // refund/agreeRefundv2 特例走 aliyizhan.com
  axios.post(basePath + path, data).then(res => {
    res.success ? cb(res)
      : res.code === "U1008" ? reAuthorize()   // 跳登录/续权
      : /* toast "服务器繁忙,请稍后重试!"（含中文则透传 res.msg） */
  })
}
```

- axios 请求拦截器统一 `withCredentials = true`（跨域携带 Cookie）
- 响应拦截器：`typeof body === "string"` 时先 AES 解密（说明加密响应整体是一个 base64 字符串）

## 3. 响应信封

```jsonc
// 明文（encrypt:false，如错误/未登录）
{ "code": "U1008", "msg": "没有登录或登陆超时，请重新登录！", "success": false, "encrypt": false }
// encrypt:true 时整个响应体是 base64 密文，解密后同构
```

**密文与明文的判别靠 Content-Type（实测）**：

- `Content-Type: application/wxt;charset=UTF-8` → 整包响应体是 base64 密文，需 AES-128-ECB 解密（key 见下）
- `Content-Type: application/json` → 明文 JSON

已知业务 code：`U1008` 未登录、`V1001` 菜鸟地址/快递不匹配。

## 4. 登录（前置条件）

### 4.1 账号登录

```
POST https://yxcapp.cn/user/loginAuto.action?marketCode=gz
{ "authorizedCode": "REQUEST_AUTHORIZE", "platform": "WEB", "software": "3",
  "userName": "<手机号>", "password": "<md5(明文密码)>" }   // 模块749=手写MD5
```

成功响应 `data.user` + `data.authorizedCode`，前端存 `sessionStorage.userInfo`。
页面另有本地 canvas 验证码（自画自校验，不参与服务端请求）。

### 4.2 微信扫码

```
GET  https://yxcapp.cn/cloudAlbumAdmin/generateAdminLoginQRCode.action?appType=1&unionId=<guid>  → 二维码图
GET  https://yxcapp.cn/user/cloudAlbumLogin.action?appType=1&unionId=<guid>                      → 每 1.5s 轮询直到成功
```

## 5. 发布商品四步流水

### 5.1 表单模型（组件 data 中的 params）

```js
{
  serviceId: "", term: "",            // 客服/有效期
  categoryId: "0", crowdId: "0",      // 市场分类/人群属性（来自 getAllTypeAndCrowdAttr）
  description: "",                    // 描述
  feeShopping: "1",                   // 运费模式
  gVos: [],                           // 规格（默认 [{specGoodsPrice:"0",...}]）
  labels: [],                         // label_id 数组，提交前解析为完整 label 对象
  mediaType: "0",                     // 0=图片 1=视频
  pictureCount: "2", price: "", res: "300x205",
  state: "1",                         // 上架状态
  tid: "", address: ""                // address=档口名
}
```

### 5.2 第一步：创建商品（拿 pid + code）

```
POST /personProduct/V4/addProduct.action        // 新建
POST /personProduct/update.action               // 编辑（已带 id）
```

- 提交体 = `JSON.parse(JSON.stringify(params))` 深拷贝，`labels` 替换为按 label_id 从 `shopLabel` 解析出的对象数组
- 成功：`data.pid`（商品 id，回填 `params.id`）、`data.code`（商品编码）
- `authorizedCode = Base64.encode(data.code)`（模块 650 = js-base64，**不是**加密）
- 失败：`data.msg` toast

### 5.3 第二步：逐文件上传

每个待传文件（status === "ready"）单独发一个 XHR：

```
POST https://yxcapp.cn/fileUpload/upload.action
Content-Type: multipart/form-data       // ⚠️ 实测必须带 JSESSIONID Cookie，不带返回 U1008
file   = <File>                          // 图片原样；视频重命名为 "1.mp4"...
name   = <文件名>                         // 图片按序号 "0.jpg","1.jpg"...；视频封面固定 "0.jpg"
pid    = <addProduct 返回的商品id>
authorizedCode = <Base64(code)>
// 附加标志（按文件类型，值均为 true）：
pc_private_product_flag        // 普通图片
private_product_video_flag     // 视频
private_product_video_pic_flag // 视频封面（首帧 base64 转成的 "0.jpg"）
```

- 视频：单视频模式 `mediaType="1"`，前端抽首帧转 base64 存为 `videoPic`，先传封面再传视频；`beforeUpload` 限制视频 < 50MB
- 图片在前端本地压缩（`fileOptions: {compress:true, width:960, height:768, quality:0.9}`）

### 5.4 第三步：断点续传/重试校验

```
GET /fileUpload/verifyUpload.action?type=0&pid=<商品id>
→ data.list = 已成功上传的文件名数组
```

- 回调里逐个 onSuccess 后调用；若当前文件名已在 list 中 → 直接标 `success` 跳过重传
- 失败重试：`onSuccess/onError` 汇总后仍有未完成文件且 `uploadIndex <= 5` → 再跑一轮 `saveImage()`（最多重试 5 轮）

### 5.5 第四步：收尾上架

```
POST /personProduct/updateStatus.action  { "id": pid, "status": params.state }
```

成功后 toast「上传成功」并跳转 `/productMgmt`（商品管理）。

## 6. 配套端点（同页面用到）

| 端点 | 用途 |
|---|---|
| `GET /myStoreV2.action` | 我的店铺信息 |
| `POST /user/findShowMainProductType.action`、`/user/V2/isShowMainType.action` | 主分类开关/内容 |
| `GET https://gz.aliyizhan.com/marketTypeStore/getAllTypeAndCrowdAttr` | 市场分类+人群属性（categoryId/crowdId 数据源，走 aliyizhan 域） |
| `/productType/getUserlabels.action`（+ add/edit/deleteUserlabel、getUserlabelsWithProduct） | 店铺标签 CRUD（labels 数据源） |
| `/personProduct/getPersonProductByType.action` / `getPersonProduct.action` / `getMyProductByCodeNumV2.action` | 编辑模式回填（路由 `?pid=`） |
| `/personProduct/addGoodsSpecByPersonProductCode.action`、`/shopping/findGoodsSpec.action`、`/shopping/deleteGoodsSpec.action`、`/shopping/batchModifyInventorys.action` | 规格（gVos：specName/specGoodsPrice/specGoodsStorage）与库存 |

## 7. 对接本项目的要点

1. **会话互通（已实测确认）**：yxcapp.cn 登录得到的 `JSESSIONID` 在 `gz.aliyizhan.com` 同样有效，且与项目 `query-best-selling.ts` 里旧 cookie 解析出**同一账号**（访客数据密文逐字节一致，storeVisitorNum=130）。整个生态（yxcapp / gz.aliyizhan / gxhy1688）共用一套账号会话——**一处登录，处处可用**
2. **解密**：密文端点返回 `Content-Type: application/wxt`，响应体整包为 base64 密文，用现有 `decryptToObject(cipher, 'wxtdefgabcdawn12')` 解；`application/json` 端点直接 JSON.parse。参考 `postAndDecode` 的「先 parse 后解密」双分支写法
3. **上传接口也要 Cookie**（实测修正）：`pid + authorizedCode(=Base64(code))` 之外还验会话，无 Cookie 返回 U1008。authorizedCode 决定"能传给哪个商品"，Cookie 决定"你是谁"
4. **登录**：若要程序化登录，`loginAuto.action` 密码做 MD5；`marketCode=gz` 与现有体系一致
5. **上传顺序约束**：必须先 addProduct 拿 pid 再传文件，最后 updateStatus；文件名（"0.jpg" 起）与 pictureCount 需一致
6. **配额**：`getPersonProductByType` 响应带 `data.info.{day_upload, mouth_upload, upload_count}` 上传配额字段，对接时可顺带展示

## 8. 实测记录（2026-12-15，用户提供登录态）

> 搬图功能（别人店铺 → 自己账号）的数据源侧调研见 [2026-12-15-gxhy1688-shop-source-api.md](./2026-12-15-gxhy1688-shop-source-api.md)：gxhy1688 店铺页匿名可拉全量商品+图片直链，本文档的发布流水即目标侧。

- [x] 会话有效性：`getUserlabels` / `getPersonProductByType` 明文返回 success——但**空列表是假象**：这两个端点（及 `myStoreV2`、`findShowMainProductType`、`getUserlabelsWithProduct`）都要求传账号 uid（`getUserlabels` 传 `{uid}`，列表传 `{pageIndex, pageSize, uid}`，`myStoreV2` 传 `{storeName: uid}`，源码均取自 `sessionStorage.userInfo.id`），缺 uid 时不报错而是静默返回空。账号实际有商品和标签
- [x] **uid 只能从登录响应获得**（`loginAuto` 返回的 `data.user.id` 存 sessionStorage），未发现任何"当前会话用户"查询端点——对接时必须在登录环节把 uid 持久化
- [x] 互通：yxcapp JSESSIONID 调 `gz.aliyizhan.com/visitor/queryCustomerViewByConditionV2`（JSON body + okhttp UA + `searchType` 参数）成功，与旧 cookie 同数据（ vroList 里商品真实存在，如 code 1165578169）
- [x] 密文响应：`getAllTypeAndCrowdAttr`（GET）与访客接口（POST，`application/wxt`）解密成功，信封 `{encrypt, code, msg, data, success}`
- [x] 方法约束：`queryCustomerViewByConditionV2` 仅 POST、`getAllTypeAndCrowdAttr` 仅 GET（405 实测）
- [x] 参数敏感性：缺 `searchType` 或 body 格式不对 → 解密后 `{"msg":"服务器繁忙...","success":false}`
- [x] 带 uid 复验（uid `79fdffdf...` 由用户提供）：`getUserlabels` 返回真实标签（label_id/label_name/label_url/sort/productCount）；`getPersonProductByType` 返回真实商品。商品行约 70 字段，关键字段：`id`/`pid`、`code`、`title`、`description`、`price`(数字)、`pictureCount`、`state`(1=在架)、`labels`、`gVos`、`pics`、`address`、`mediaType`、**`uploadAuthCode`**（商品级授权码直接可取，无需自己 Base64(code)）、`isSellOut`、`sales`；`data.info.upload_count`=7719
- [x] **authorizedCode 的三个来源**：① 账号登录响应 `data.authorizedCode`（前端拷进 sessionStorage.userInfo；**扫码登录分支不存**，但响应体里同样有，可在 DevTools Network 的 `cloudAlbumLogin.action` 响应里看到）② 每个商品：`addProduct` 响应 `data.code` 的 Base64，且商品列表行直接带 `uploadAuthCode` 字段 ③ 用于 `/user/V2/authorizeV2.action` `{uid, authorizedCode}` 会话静默续权与 `upload.action` 表单
- [x] **addProduct 全链路已实测（2026-12-15，用户授权）**，共产建 5 个测试商品、全部用 `deleteArray` 清理：
  - `addProduct` 响应 `data = {code, pid, productCode}`（code 是 32 位 uuid，productCode 是 10 位数字编码）
  - **价格语义（重要）**：顶层 `price` 不落库——数字 `1`、字符串 `"888"` 都变 `0`；**真实价格必须放 `gVos[0]`**：`{"specName":"默认规格","specGoodsPrice":888,"specGoodsStorage":99}`，列表行的 `price` 即由它派生（核对过账号现有商品 30/30 全部如此）
  - **可见性**：未调 `updateStatus` 上架的商品不出现在 `getPersonProductByType` 列表（建完直接查会"未找到"，别误判失败）
  - `upload.action` 无 Cookie → `U1008`（见 7.3 修正）
  - `verifyUpload` 响应 `data.list` 含已传文件 + **服务端自动生成的 `small.jpg` 缩略图**；`data.authorize` 回显商品 code
  - `updateStatus {"id": pid, "status": "1"}` → 商品 `state=1` 上架、列表可见，pics 落到 `product.aliyizhan.com/person/{uid}/{pid}/{N}.jpg`
  - 删除：`POST /personProduct/deleteArray.action`，body 直接是 id 数组 `["<pid>"]`；另有 `upShelfArray.action` 批量上架
- [x] updateStatus 的 `status:"1"` = 上架（实测）
- [ ] 视频首帧封面是否必须（`private_product_video_pic_flag` 省略时的行为；本轮无视频样本）

## 附：产物文件

- `https://pc.yxcapp.cn/js/app.js`（路由 + 请求封装 + 解密拦截器）
- `https://pc.yxcapp.cn/js/login.min.js`（登录，含 MD5 模块 749）
- `https://pc.yxcapp.cn/js/productUpload.min.js`（发布商品主逻辑，532KB）
- `https://pc.yxcapp.cn/js/manifest.js`（chunk 名映射：1→productUpload.min.js）
