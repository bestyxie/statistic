import { describe, expect, it } from 'vitest'
import { computeNewPrice, parsePriceInput } from '../priceEdit'

describe('parsePriceInput', () => {
  it('parses absolute target price', () => {
    expect(parsePriceInput('128')).toEqual({ mode: 'absolute', value: 128 })
    expect(parsePriceInput('0.5')).toEqual({ mode: 'absolute', value: 0.5 })
  })

  it('parses relative increase and decrease', () => {
    expect(parsePriceInput('+10')).toEqual({ mode: 'relative', value: 10 })
    expect(parsePriceInput('-10')).toEqual({ mode: 'relative', value: -10 })
  })

  it('trims whitespace', () => {
    expect(parsePriceInput('  -2.5  ')).toEqual({ mode: 'relative', value: -2.5 })
  })

  it('returns null for empty input', () => {
    expect(parsePriceInput('')).toBeNull()
    expect(parsePriceInput('   ')).toBeNull()
  })

  it('returns null for invalid formats', () => {
    expect(parsePriceInput('abc')).toBeNull()
    expect(parsePriceInput('1.2.3')).toBeNull()
    expect(parsePriceInput('.5')).toBeNull()
    expect(parsePriceInput('1.')).toBeNull()
  })

  it('returns null for non-finite values', () => {
    expect(parsePriceInput('9'.repeat(400))).toBeNull()
  })

  it('rejects zero delta in relative mode', () => {
    expect(parsePriceInput('+0')).toBeNull()
    expect(parsePriceInput('-0')).toBeNull()
  })

  it('rejects non-positive absolute price', () => {
    expect(parsePriceInput('0')).toBeNull()
    expect(parsePriceInput('0.0')).toBeNull()
  })
})

describe('computeNewPrice', () => {
  it('returns absolute value as-is', () => {
    expect(computeNewPrice(100, { mode: 'absolute', value: 128 })).toBe(128)
    expect(computeNewPrice(null, { mode: 'absolute', value: 128 })).toBe(128)
  })

  it('adds or subtracts from current price', () => {
    expect(computeNewPrice(100, { mode: 'relative', value: 10 })).toBe(110)
    expect(computeNewPrice(100, { mode: 'relative', value: -10 })).toBe(90)
  })

  it('rounds floating point errors to 2 decimals', () => {
    expect(computeNewPrice(0.1, { mode: 'relative', value: 0.2 })).toBe(0.3)
  })

  it('returns null when current price is missing in relative mode', () => {
    expect(computeNewPrice(null, { mode: 'relative', value: 10 })).toBeNull()
  })

  it('returns null when relative result is not positive', () => {
    expect(computeNewPrice(10, { mode: 'relative', value: -10 })).toBeNull()
    expect(computeNewPrice(10, { mode: 'relative', value: -20 })).toBeNull()
  })
})
