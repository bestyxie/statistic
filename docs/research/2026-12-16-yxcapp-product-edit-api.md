# yxcapp.cn 商品编辑（改价）接口调研

> 调研日期：2026-12-16
> 目标页面：https://pc.yxcapp.cn/#/Editedgoods（商品编辑页，chunk 2 = `js/Editedgoods.min.js`，526KB）
> 方法：webpack 产物静态分析 + 登录态实测（一次性测试商品，全部 deleteArray 清理）
> 结论可信度：编辑端点契约源码逐行核对 + 最小 payload 改价**已实测通过**；serviceId/term 保全性一项未验证（见 §5）

## 1. 摘要

- 编辑页用的是 **`POST /personProduct/updateByAlbum.action`**——不是发布页编辑分支的 `update.action`（那是 productUpload 组件复用发布流水时的端点）。改价应对接 `updateByAlbum`
- 标签走独立端点 `updateLabelByPid {pid, label:[label_id]}`，不在 updateByAlbum 主提交里生效（提交体里 labels 只带 `{label_id}` 数组）
- **前端唯一硬校验是价格**（`请填写价格`）；`term`（发货时效）/`serviceId`（售后服务）仅当账号是市场源/微商源（`localStorage.isStoreData` 的 `marketSource || wsSource`）时必填
- **实测：最小 payload 改价可行**——只发 `{id, code, price, gVos:[{specName,specGoodsPrice,specGoodsStorage}]}` 即成功，价格 1 分钟内生效，描述/图片数/上架状态全部保留

## 2. 编辑页提交体（源码）

```js
// Editedgoods.min.js saveProduct()：
// 前置校验：价格必填；市场源/微商源账号还要求 term/serviceId
if (params.gVos.length == 0)
  params.gVos.push({specGoodsPrice: params.price, specGoodsStorage: "99", specName: "默认规格"})
for (i in params.gVos) params.gVos[i].specGoodsPrice = parseFloat(params.price)  // 顶层 price 统一写入每个规格
var s = JSON.parse(JSON.stringify(params))   // 完整深拷贝
s.labels = [...仅 label_id...]               // labels 替换为 {label_id} 数组
s.code = this.$route.query.code              // 10 位数字编码
postResponse("/personProduct/updateByAlbum.action", s, ...)
```

- 网站自己**永远全量提交**（完整 params 深拷贝），从不发部分字段
- params 数据模型：`{description, state, serviceId, term, price, address, code, labels, holder, mediaType, pictureCount, source, id, tid, picturePath, isOnePicLine, isSystemErweima, categoryId, crowdId, gVos}`
- 回填：`POST /personProduct/getPersonProduct.action {code}`（code = 10 位数字编码）返回整行数据，前端直接 `params = data`——**单件读回就靠它**（价格改动 1 分钟内可见）

## 3. 实测记录（2026-12-16，测试商品全部清理）

- [x] **最小 payload 改价成功**：`updateByAlbum {id, code: productCode, price: 250, gVos:[{specName:"默认规格", specGoodsPrice:250, specGoodsStorage:99}]}` → `{success:true}`；单件接口读回 price=250，**description / pictureCount / state 均保留**，1 分钟内生效
- [x] **gVos 是整组重建**：改价后规格行 id 变化（新 spec id）、goodsCode 不变——后端删旧建新，不是原行 UPDATE
- [x] 单件接口 `getPersonProduct {code}` 对 **serviceId / term / serviceName / termName 一律返回 null**（建品时明明传了 serviceId:"1"/term:1 也是 null）——这两组字段只有列表接口 `getPersonProductByType` 的行才回填（与 2026-12-15 调研一致）
- [x] 列表接口对新商品有 10 分钟级索引延迟（keyWord 搜索也查不到），验证新商品别依赖列表
- [x] 改价不需要重新传图 / updateStatus（state 保留）

## 4. 对接「修改价格」功能的要点

1. **请求形状**（照抄实测通过的最小 payload 即可）：

   ```
   POST https://yxcapp.cn/personProduct/updateByAlbum.action?marketCode=gz
   Content-Type: application/json;charset=UTF-8 + JSESSIONID Cookie + UA（必带，见 wxt.ts 教训）
   { "id": "<pid>", "code": "<10位数字编码>", "price": <新价>,
     "gVos": [{ "specName": "默认规格", "specGoodsPrice": <新价>, "specGoodsStorage": 99 }] }
   ```

2. 响应是明文 JSON 信封（`application/json`，无需 wxt 解密），`success:false` 时 `msg` 带原因（含限流文案「服务器繁忙」+ TraceID，可直接透传给前端）
3. 多规格商品注意：网站编辑页的行为是**所有规格统一改成同一价**（循环覆写 specGoodsPrice）；最小 payload 传单条「默认规格」会把多规格压成单规格——若要保多规格，先用 `getPersonProduct {code}` 读原 gVos，逐条只改 specGoodsPrice 再整组回传
4. 改价后无需其他收尾（不上图、不 updateStatus）
5. 可用 `getPersonProduct {code}` 做改后校验（约 1 分钟生效）

## 5. 遗留验证项

- [ ] **最小 payload 是否清掉 serviceId/term**（售后服务/发货时效）：单件接口读不到这两组字段、列表接口当日被限流，未闭环。已设计好决定性实验：对一个**已有售后设置的老商品**发「价格原样」的最小 payload（对商品零可见改动），用列表接口读回 serviceName/termName 对比。若证实会清，改价 payload 里显式带上 `serviceId` / `term` 即可（选项 id 字典在 2026-12-15 gxhy 调研 §6.6）
- [ ] 空字符串 vs 缺省字段的语义差异（编辑页普通账号提交 serviceId:""/term:""——网站自身行为，可作参考对照）

## 6. 限流记录（重要教训）

- 触发：40 分钟内建 5 个测试商品 + 多次列表查询（pageSize 20~30、含 keyWord 搜索）后，**列表/聚合查询类端点**开始返回明文 `{"msg":"服务器繁忙，请稍后再试！\nTraceID：...","success":false}`
- **范围性限流，不是 ban**（2026-12-16 分层验证）：
  - 被限：`getPersonProductByType`、`getPersonProductByLabelAndKeyword`（列表）、`myStoreV2`（店铺聚合）
  - 正常：`getPersonProduct {code}`（单件点查，同 IP 同 Cookie 读到真实商品全量数据）、`getUserlabelsWithProduct`（57 标签）、全部写操作（addProduct/updateByAlbum/upload/updateStatus/deleteArray）
  - 即：IP、会话、账号都没被封，只是重查询被熔断
- 持续 1 小时以上未自动解除（解除时长未测得）；**影响面**：每日导入功能（走 `getPersonProductByLabelAndKeyword`）在限流窗口内会失败，CI 定时任务若撞上会挂
- 教训：批量操作必须串行 + 间隔；「服务器繁忙」识别为可重试错误（带 TraceID 可透传）；**优先用单件点查接口**做校验（改价功能的验证已按此设计）

## 附：产物文件

- `https://pc.yxcapp.cn/js/Editedgoods.min.js`（商品编辑页，模块 393）
- `https://pc.yxcapp.cn/js/productUpload.min.js`（发布页，编辑分支走 update.action，532KB）
- `https://pc.yxcapp.cn/js/manifest.js`（chunk 名映射：2→Editedgoods，4→productMgmt）
