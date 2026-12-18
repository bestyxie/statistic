export interface ScriptAliyizhanCredentials {
  cookie: string
  equipUuid: string
}

/** 脚本侧通过已登录 token 获取当前账号的 ali yizhan 凭证（未配置返回 undefined） */
export async function fetchAliyizhanCredentials(
  apiBase: string,
  token: string,
): Promise<ScriptAliyizhanCredentials | undefined> {
  try {
    const res = await fetch(`${apiBase}/settings/credentials`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!res.ok) return undefined
    const data = await res.json() as { aliyizhan_cookie?: string; aliyizhan_equip_uuid?: string }
    if (!data.aliyizhan_cookie || !data.aliyizhan_equip_uuid) return undefined
    return { cookie: data.aliyizhan_cookie, equipUuid: data.aliyizhan_equip_uuid }
  } catch {
    return undefined
  }
}
