import { randomUUID } from 'node:crypto'

import { expect, test } from '@playwright/test'

import { isProductHome } from '../shared/product-settings'
import { guardedExec, guardedSql } from '../support/managed-target.mjs'
import { preparePasswordAccount } from '../support/password-account'

import { proveOwnedRefresh } from './credential-containment.helpers'
import { loginViaUi, TEST_PASSWORD } from './helpers'

const day = 86_400_000

function familyDates(email: string, elapsedDays: number) {
  // Translate the fixture's dates into the running services' clock rather than
  // changing their clocks. Each jump retains the age acquired on the previous jump.
  return JSON.parse(
    guardedSql(
      `WITH aged_family AS (
         UPDATE core.auth_session_families AS family
         SET "createdAt" = family."createdAt" - make_interval(days => :'elapsed'::int),
             "expiresAt" = family."expiresAt" - make_interval(days => :'elapsed'::int),
             "absoluteUntil" = family."absoluteUntil" - make_interval(days => :'elapsed'::int)
         FROM core.users AS actor
         WHERE family."userId" = actor.id AND actor."emailCanonical" = :'email'
           AND family."publicationState" = 'published' AND family."revokedAt" IS NULL
         RETURNING family.*
       ), aged_token AS (
         UPDATE core.sessions AS token SET "expiresAt" = family."expiresAt"
         FROM aged_family AS family
         WHERE token."familyId" = family.id AND token."revokedAt" IS NULL
         RETURNING token."expiresAt"
       ), aged_binding AS (
         UPDATE core.browser_auth_contexts AS binding
         SET "expiresAt" = binding."expiresAt" - make_interval(days => :'elapsed'::int)
         FROM aged_family AS family WHERE binding.id = family."browserContextId"
         RETURNING binding.id
       )
       SELECT json_build_object(
         'id', family.id,
         'idle', (extract(epoch from token."expiresAt") * 1000)::bigint,
         'absolute', (extract(epoch from family."absoluteUntil") * 1000)::bigint,
         'created', (extract(epoch from family."createdAt") * 1000)::bigint
       ) FROM aged_family AS family, aged_token AS token, aged_binding;`,
      { email, elapsed: elapsedDays }
    ).trim()
  ) as { id: string; idle: number; absolute: number; created: number }
}

test.use({ trace: 'off', screenshot: 'off', video: 'off' })

test('regular browser refresh survives day 7 and 14 while keeping the original maximum', async ({
  page,
}) => {
  test.setTimeout(75_000)
  const email = `t182-calendar-${randomUUID()}@e2e.amcore.test`
  const id = await preparePasswordAccount(email, TEST_PASSWORD)
  await loginViaUi(page, email)
  await page.waitForURL(isProductHome)
  // Stop the dashboard's automatic GETs from racing the test's protected reads.
  const context = page.context()
  await page.close()
  const cookies = (await context.cookies()).filter(({ name }) =>
    ['amcore_session', 'amcore_browser_context'].includes(name)
  )
  expect(cookies).toHaveLength(2)
  const sid = cookies.find(({ name }) => name === 'amcore_session')!
  const key = `web:session:v1:${sid.value}`
  const issued = familyDates(email, 0)
  expect(issued.absolute - issued.idle).toBe(150 * day)
  for (const elapsed of [7, 14]) {
    const aged = familyDates(email, 7)
    expect(aged.absolute).toBe(issued.absolute - elapsed * day)
    expect(aged.created).toBe(issued.created - elapsed * day)
    expect(guardedExec('redis', 'redis-cli', 'PEXPIREAT', key, String(aged.idle)).trim()).toBe('1')
    await context.addCookies(
      cookies.map((cookie) => ({ ...cookie, expires: cookie.expires - elapsed * 86_400 }))
    )
    await proveOwnedRefresh(sid.value, { id, email }, async () => {
      const me = await context.request.get('/api/auth/me')
      expect(me.status()).toBe(200)
      expect((await me.json()).user.email).toBe(email)
    })
    const refreshed = familyDates(email, 0)
    expect(refreshed.id).toBe(issued.id)
    expect(refreshed.absolute).toBe(aged.absolute)
    expect(refreshed.idle - aged.idle).toBeGreaterThanOrEqual(7 * day)
    expect(refreshed.absolute).toBeGreaterThan(refreshed.idle)
    expect(Number(guardedExec('redis', 'redis-cli', 'PEXPIRETIME', key).trim())).toBe(
      refreshed.idle
    )
    expect(await context.cookies()).toEqual(
      expect.arrayContaining(
        cookies.map((cookie) => ({ ...cookie, expires: cookie.expires - elapsed * 86_400 }))
      )
    )
  }
})
