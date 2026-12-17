export interface PriceInput {
  /** absolute：直接设置目标价；relative：在当前价基础上增减 */
  mode: 'absolute' | 'relative'
  /** absolute 为目标价；relative 为增减金额（可正可负） */
  value: number
}

/** 解析改价输入：支持目标价（如 128）或相对增减（如 +10 / -10） */
export function parsePriceInput(raw: string): PriceInput | null {
  const s = raw.trim()
  if (!s) return null
  if (!/^[+-]?\d+(\.\d+)?$/.test(s)) return null
  const n = Number(s)
  if (!Number.isFinite(n)) return null
  if (s.startsWith('+') || s.startsWith('-')) {
    if (n === 0) return null
    return { mode: 'relative', value: n }
  }
  if (n <= 0) return null
  return { mode: 'absolute', value: n }
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

/** 根据当前价与输入计算改价后的价格；无法计算（无当前价/结果非正数）返回 null */
export function computeNewPrice(currentPrice: number | null, input: PriceInput): number | null {
  if (input.mode === 'absolute') return input.value
  if (currentPrice === null) return null
  const next = round2(currentPrice + input.value)
  return next > 0 ? next : null
}
