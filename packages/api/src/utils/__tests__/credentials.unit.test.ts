import { describe, expect, it } from 'vitest'
import {
  getAliyizhanCredentials,
  getYxcappCredentials,
  normalizeCookie,
} from '../credentials'
import { createInMemoryD1 } from '../../local-db'

describe('normalizeCookie', () => {
  it('returns empty for non-string or blank input', () => {
    expect(normalizeCookie(undefined)).toBe('')
    expect(normalizeCookie(null)).toBe('')
    expect(normalizeCookie('   ')).toBe('')
  })

  it('adds JSESSIONID prefix when only value provided', () => {
    expect(normalizeCookie('abc')).toBe('JSESSIONID=abc')
  })

  it('keeps full cookie string unchanged', () => {
    expect(normalizeCookie(' JSESSIONID=abc; other=1 ')).toBe('JSESSIONID=abc; other=1')
  })
})

describe('getYxcappCredentials / getAliyizhanCredentials', () => {
  it('returns empty when account has no credential row', async () => {
    const db = await createInMemoryD1()
    await db.prepare("INSERT INTO accounts (id, name) VALUES ('acc-x', 'X')").run()

    expect(await getYxcappCredentials(db, 'acc-x')).toEqual({ holder: '', cookie: '' })
    expect(await getAliyizhanCredentials(db, 'acc-x')).toEqual({ cookie: '', equipUuid: '' })
  })

  it('returns account custom credentials with normalized cookies', async () => {
    const db = await createInMemoryD1()
    await db.prepare("INSERT INTO accounts (id, name) VALUES ('acc-x', 'X')").run()
    await db.prepare(
      `INSERT INTO account_credentials (account_id, yxcapp_holder, yxcapp_cookie, aliyizhan_cookie, aliyizhan_equip_uuid)
       VALUES ('acc-x', 'h-custom', 'yc', 'ali', 'eq-custom')`
    ).run()

    expect(await getYxcappCredentials(db, 'acc-x')).toEqual({
      holder: 'h-custom',
      cookie: 'JSESSIONID=yc',
    })
    expect(await getAliyizhanCredentials(db, 'acc-x')).toEqual({
      cookie: 'JSESSIONID=ali',
      equipUuid: 'eq-custom',
    })
  })

  it('returns empty per-field when stored values are empty', async () => {
    const db = await createInMemoryD1()
    await db.prepare("INSERT INTO accounts (id, name) VALUES ('acc-x', 'X')").run()
    await db.prepare("INSERT INTO account_credentials (account_id) VALUES ('acc-x')").run()

    expect(await getYxcappCredentials(db, 'acc-x')).toEqual({ holder: '', cookie: '' })
    expect(await getAliyizhanCredentials(db, 'acc-x')).toEqual({ cookie: '', equipUuid: '' })
  })
})
