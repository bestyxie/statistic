/** 从用户输入（裸 uid 或完整店铺链接）解析 32 位店铺 uid，识别不出返回空串 */
export function parseShopUid(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) return ''
  const fromParam = trimmed.match(/userCode=([0-9a-fA-F]{32})/)
  if (fromParam) return fromParam[1]
  if (/^[0-9a-fA-F]{32}$/.test(trimmed)) return trimmed
  return ''
}
