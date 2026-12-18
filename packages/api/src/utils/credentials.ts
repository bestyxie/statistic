export interface YxcappCredentials {
  holder: string
  cookie: string
}

export interface AliyizhanCredentials {
  cookie: string
  equipUuid: string
}

/** 允许用户只填 JSESSIONID 值，自动补全为 JSESSIONID=xxx */
export function normalizeCookie(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const value = raw.trim()
  if (!value) return ''
  return value.includes('JSESSIONID=') ? value : `JSESSIONID=${value}`
}

export async function getYxcappCredentials(db: D1Database, accountId: string): Promise<YxcappCredentials> {
  const row = await db
    .prepare('SELECT yxcapp_holder, yxcapp_cookie FROM account_credentials WHERE account_id = ?')
    .bind(accountId)
    .first<{ yxcapp_holder: string; yxcapp_cookie: string }>()
  return {
    holder: row?.yxcapp_holder?.trim() || '',
    cookie: normalizeCookie(row?.yxcapp_cookie),
  }
}

export async function getAliyizhanCredentials(db: D1Database, accountId: string): Promise<AliyizhanCredentials> {
  const row = await db
    .prepare('SELECT aliyizhan_cookie, aliyizhan_equip_uuid FROM account_credentials WHERE account_id = ?')
    .bind(accountId)
    .first<{ aliyizhan_cookie: string; aliyizhan_equip_uuid: string }>()
  return {
    cookie: normalizeCookie(row?.aliyizhan_cookie),
    equipUuid: row?.aliyizhan_equip_uuid?.trim() || '',
  }
}
