import { describe, expect, it } from 'vitest'
import { parseShopUid } from '../parseShopUid'

describe('parseShopUid', () => {
  const UID = '44c0ac3d612e4220b2507d91bd8c863d'

  it('裸 uid 原样返回', () => {
    expect(parseShopUid(UID)).toBe(UID)
  })

  it('从店铺链接的 userCode 参数中提取', () => {
    expect(parseShopUid(`https://gxhy1688.com/shopindex?userCode=${UID}`)).toBe(UID)
    expect(parseShopUid(`https://gxhy1688.com/shopindex?userCode=${UID}&marketCode=gz`)).toBe(UID)
  })

  it('带空格的原样裁剪', () => {
    expect(parseShopUid(`  ${UID}  `)).toBe(UID)
  })

  it('无法识别时返回空串', () => {
    expect(parseShopUid('')).toBe('')
    expect(parseShopUid('https://gxhy1688.com/shopindex')).toBe('')
    expect(parseShopUid('hello')).toBe('')
    expect(parseShopUid('44c0ac3d612e4220b2507d91bd8c863')).toBe('') // 31 位不够
  })
})
