#!/usr/bin/env npx tsx
import { queryCustomerViewByCondition } from './query-best-selling'
import { fetchAliyizhanCredentials } from './fetch-credentials'
import { getBeijingYesterday } from './date-utils'

const API_BASE = 'http://localhost:3001/api'
const SHOP_ID = 'eee675ce-2a83-4413-96b2-155c2c0385a4'

async function main() {
  const yesterday = getBeijingYesterday()

  // 登录
  const loginRes = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: process.env.ADMIN_USER || 'admin', password: process.env.ADMIN_PASS || 'admin123' }),
  })
  const { token } = await loginRes.json() as { token?: string }
  const aliyizhanCreds = token ? await fetchAliyizhanCredentials(API_BASE, token) : undefined
  if (!token || !aliyizhanCreds) {
    console.log('登录失败或未配置 ali yizhan 凭证，请先在系统「凭证设置」页面配置')
    process.exit(1)
  }

  const r = await queryCustomerViewByCondition({ pageIndex: 10, searchDay: 1, pageSize: 30 }, aliyizhanCreds)
  const storeVisitorNum = r?.data?.vroVO?.storeVisitorNum ?? r?.data?.vroList?.length ?? 0
  console.log(`昨日 (${yesterday}) 店铺总访客: ${storeVisitorNum}`)

  const res = await fetch(`${API_BASE}/stats/import-shop-stats`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ shop_id: SHOP_ID, date: yesterday, visitor_count: storeVisitorNum }),
  })
  console.log(await res.json())
}

main()
