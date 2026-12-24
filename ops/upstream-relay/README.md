# 上游中转（绕过 gxhy1688 对 Cloudflare 出口的封禁）

## 背景

gxhy1688 的 WAF 长期封禁 Cloudflare Workers 出口 IP 段（表现为列表接口返回**多年前的旧数据**，
顺序随机、内容每次不同，且可能混入个别新日期；本地直连 / GitHub Actions（美国 Azure 出口）均返回正常数据）。
API worker 的 gxhy 请求因此改经一个自建中转发出去——只换出口 IP，请求内容（AES 密文）原样透传。

- worker 侧开关：环境变量 `UPSTREAM_PROXY_URL` / `UPSTREAM_PROXY_SECRET`（见 `packages/api/src/utils/proxy.ts`），
  **不配置则全部直连**（本地开发不受影响）
- 域名白名单（worker 侧与中转侧双重限制）：仅 `gxhy1688.com` 及其子域名
- yxcapp（带登录凭证的目的站）**永远直连**，不出站
- 兜底：`/transfer/source/list` 降级检测（超过半数条目早于一年 → 503 + 5 分钟冷却），中转异常时不会静默展示旧数据

## 部署（Vercel Functions，约 5 分钟）

函数文件：`vercel/api/relay.mjs`（Web Standard handler，零依赖）+ `vercel/vercel.json`（固定 `hnd1` 区域）。
Deno Deploy 已停止新注册并将在 2027-04 关停，不再作为部署选项。

1. 用 GitHub 登录 <https://vercel.com>（Hobby 免费，限非商业用途；商业用途升级 Pro 或换 Netlify/VPS）
2. 本机执行（`api.vercel.com` 需走代理）：
   ```bash
   export HTTPS_PROXY=http://127.0.0.1:7890 HTTP_PROXY=http://127.0.0.1:7890 NODE_USE_ENV_PROXY=1
   cd ops/upstream-relay/vercel
   npx vercel login
   npx vercel link                 # 创建项目，例如 statistic-upstream-relay
   SECRET=$(openssl rand -hex 32)
   npx vercel env add RELAY_SECRET --environment production --value "$SECRET" --yes
   npx vercel --prod
   ```
3. 部署后地址形如 `https://<project>.vercel.app/api/relay`
4. 自测：`curl -s -o /dev/null -w '%{http_code}\n' 'https://<project>.vercel.app/api/relay?url=https%3A%2F%2Fgxhy1688.com%2F'`
   —— 应返回 `403`（函数活着、密钥校验生效）
   - **区域当前固定 `icn1`（首尔）**：实测默认 `iad1`、`sfo1` 同样被 gxhy 返回 2023/2024 旧数据，`sin1` 连接 gxhy 超时；`hnd1` 初次成功但随后连接超时，切到 `icn1` 后经 CF 出口实测正常。不要删除或改 `vercel.json`；若以后 `icn1` 也超时，换 `kix1` 等亚洲区并重新实测。
5. Cloudflare Dashboard → Workers & Pages → **statistic-api** → Settings → Variables and Secrets → Add：
   - `UPSTREAM_PROXY_URL` = `https://<project>.vercel.app/api/relay`（不要带 `?url=` 或尾部斜杠）
   - `UPSTREAM_PROXY_SECRET` = 同一个密钥（Secret 类型）
6. 部署 API worker 并执行 `packages/api/migrations/008_source_shop_info_cache.sql`
7. 打开生产搬运页验证商品日期为最新

## 其他平台

- `relay.deno.ts`：Deno 运行时版本，仅适合有 Deno 的 VPS
  （`RELAY_SECRET=xxx deno run --allow-net --allow-env relay.deno.ts`）；Deno Deploy 已不可新注册
- Netlify Functions / 任意非 Cloudflare 出口的 VPS 均可：实现同样协议后把 `UPSTREAM_PROXY_URL` 指过去
