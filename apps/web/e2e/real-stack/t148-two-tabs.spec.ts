import { randomUUID } from 'node:crypto'

import { expect, test } from '@playwright/test'

import { isProductHome, messages, productPath } from '../shared/product-settings'
import { activeTarget, guardedSql } from '../support/managed-target.mjs'
import { preparePasswordAccount } from '../support/password-account'

import { loginViaUi, logoutViaApi, TEST_PASSWORD } from './helpers'

test.use({ trace: 'off', screenshot: 'off', video: 'off' })

test('two tabs switch accounts and never restore the signed-out identity', async ({ context }) => {
  const accountA = `t148-account-a-${randomUUID()}@e2e.amcore.test`
  const accountB = `t148-account-b-${randomUUID()}@e2e.amcore.test`
  await preparePasswordAccount(accountA, TEST_PASSWORD)
  await preparePasswordAccount(accountB, TEST_PASSWORD)

  const product = activeTarget().origins.product
  const tabA = await context.newPage()
  const tabB = await context.newPage()

  await loginViaUi(tabA, accountA)
  await tabA.waitForURL((url) => isProductHome(url))
  let identity = await tabA.request.get('/api/auth/me')
  expect(identity.status()).toBe(200)
  expect((await identity.json()).user.email).toBe(accountA)
  const portal = new URL(tabA.url()).pathname

  await logoutViaApi(tabA.request, product)
  await loginViaUi(tabB, accountB)
  await tabB.waitForURL((url) => isProductHome(url))
  identity = await tabB.request.get('/api/auth/me')
  expect(identity.status()).toBe(200)
  expect((await identity.json()).user.email).toBe(accountB)

  await tabA.goto(portal)
  expect(isProductHome(new URL(tabA.url()))).toBe(true)
  identity = await tabA.request.get('/api/auth/me')
  expect(identity.status()).toBe(200)
  expect((await identity.json()).user.email).toBe(accountB)

  await logoutViaApi(tabB.request, product)
  await tabA.goto(portal)
  expect(new URL(tabA.url()).pathname).toBe(productPath('/login'))
  expect((await tabA.request.get('/api/auth/me')).status()).toBe(401)

  await loginViaUi(tabA, accountB)
  await tabA.waitForURL((url) => isProductHome(url))
  identity = await tabA.request.get('/api/auth/me')
  expect(identity.status()).toBe(200)
  expect((await identity.json()).user.email).toBe(accountB)
})

test('sign-in-again can renew credentials with a live session near the binding deadline', async ({
  page,
}) => {
  const account = `t148-explicit-reentry-${randomUUID()}@e2e.amcore.test`
  await preparePasswordAccount(account, TEST_PASSWORD)
  await loginViaUi(page, account)
  await page.waitForURL((url) => isProductHome(url))
  expect((await page.request.get('/api/auth/me')).status()).toBe(200)
  const previous = (await page.context().cookies()).find(
    (cookie) => cookie.name === 'amcore_browser_context'
  )
  expect(Boolean(previous)).toBe(true)
  expect(
    guardedSql(
      `UPDATE core.browser_auth_contexts AS context
       SET "createdAt" = clock_timestamp() - interval '13 days'
       FROM core.auth_session_families AS family
       JOIN core.users AS actor ON actor.id = family."userId"
       WHERE family.id = context."currentFamilyId" AND actor."emailCanonical" = :'email';`,
      { email: account }
    ).trim()
  ).toBe('UPDATE 1')
  await page.goto(productPath('/sign-in-again'))
  await page.getByRole('textbox', { name: messages.auth.email, exact: true }).fill(account)
  await page.getByLabel(messages.auth.password, { exact: true }).fill(TEST_PASSWORD)
  const passwordResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/auth/login' &&
      response.request().method() === 'POST'
  )
  await page.getByRole('button', { name: messages.auth.login, exact: true }).click()
  expect((await passwordResponse).status()).toBe(200)
  await page.waitForURL((url) => isProductHome(url))
  const admitted = await page.request.get('/api/auth/me')
  expect(admitted.status()).toBe(200)
  expect((await admitted.json()).user.email).toBe(account)
  const current = (await page.context().cookies()).find(
    (cookie) => cookie.name === 'amcore_browser_context'
  )
  expect(Boolean(previous && current && previous.value === current.value)).toBe(true)
})
