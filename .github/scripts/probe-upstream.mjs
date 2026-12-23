// 探针：以与生产 worker 完全相同的参数请求 gxhy 源店列表，
// 按 createdTime 判定返回顺序：降序（最新在前）= 正常 exit 0；升序 = 异常 exit 1。
// 用 run 结论本身传递结果（免读日志）：success=海外出口排序正常，failure=海外出口排序异常。
import crypto from 'node:crypto'

const KEY = Buffer.from('wxtdefgabcdawn12', 'utf8')

function encrypt(obj) {
  const c = crypto.createCipheriv('aes-128-ecb', KEY, null)
  return Buffer.concat([c.update(Buffer.from(JSON.stringify(obj), 'utf8')), c.final()]).toString('base64')
}

function decrypt(b64) {
  const d = crypto.createDecipheriv('aes-128-ecb', KEY, null)
  return Buffer.concat([d.update(Buffer.from(b64, 'base64')), d.final()]).toString('utf8')
}

const uid = process.argv[2] || 'f99e599a438f472995d6ec5fcf689121'
const resp = await fetch('https://gxhy1688.com/personProduct/getPersonProductByType.action?marketCode=gz', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/wxt;charset=UTF-8',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
  body: encrypt({ keyWord: '', pageIndex: 0, pageSize: 50, uid, labels: [], type: 0, returnCount: 1 }),
})

const env = JSON.parse(decrypt(await resp.text()))
const rows = Array.isArray(env.data) ? env.data : []
const ts = rows.map((r) => r.createdTime).filter((t) => typeof t === 'number')
if (ts.length < 2) {
  console.log('rows:', rows.length, '| success:', env.success, '| msg:', env.msg)
  process.exit(2)
}

const fmt = (t) => new Date(t).toISOString().slice(0, 10)
console.log(`rows: ${rows.length} | 首条 ${fmt(ts[0])} | 末条 ${fmt(ts[ts.length - 1])}`)
const ascending = ts[0] < ts[ts.length - 1]
console.log(ascending ? 'ORDER=ASCENDING（异常：旧数据在前）' : 'ORDER=DESCENDING（正常：最新在前）')
process.exit(ascending ? 1 : 0)
