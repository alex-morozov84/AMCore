import {
  DEFAULT_LOCALE,
  invitationFlowAuthResponseSchema,
  invitationFlowContextResponseSchema,
  localizedFrontendUrl,
} from '@amcore/shared'
import { expect, test } from '@playwright/test'

import { loginViaUi, signOutViaUi, TEST_PASSWORD, uniqueEmail } from '../real-stack/helpers'
import { inviteRecipient, membershipCount } from '../real-stack/invitation-recipient.helpers'
import { isProductHome, productPath } from '../shared/product-settings'
import { activeTarget } from '../support/managed-target.mjs'
import { preparePasswordAccount } from '../support/password-account'

test('HTTPS: a confirmed invitation handoff rejects replay after another browser session is published', async ({
  context,
  page,
}) => {
  const target = activeTarget()
  expect(target.origins.product).toMatch(/^https:/)
  const origin = target.origins.product
  const headers = { origin }
  const email = uniqueEmail('issued-ack')
  const invitation = await inviteRecipient(email)
  await preparePasswordAccount(email, TEST_PASSWORD, { emailVerified: false })
  // Ordinary password invitation confirmation is server-owned and precedes publication.
  // No page script or membership consent is involved in this HTTP-only journey.
  const ingress = await context.request.get(
    localizedFrontendUrl(origin, DEFAULT_LOCALE, `invite/accept?token=${invitation.token}`)
  )
  expect(ingress.ok()).toBe(true)
  expect(new URL(ingress.url()).pathname).toContain('/invite/flow/')
  const flowId = new URL(ingress.url()).pathname.split('/').at(-1)
  const root = `/api/invitation-flows/${flowId}`
  const current = await context.request.get(new URL(`${root}/context`, origin).href)
  expect(current.status()).toBe(200)
  const { binding } = invitationFlowContextResponseSchema.parse(await current.json())
  const prepare = await context.request.post(new URL(`${root}/auth-context`, origin).href, {
    headers,
    data: {},
  })
  expect(prepare.status()).toBe(200)
  const { attemptId } = await prepare.json()
  expect(attemptId).toEqual(expect.any(String))
  const login = await context.request.post(new URL(`${root}/login`, origin).href, {
    headers: { ...headers, 'x-amcore-login-attempt': attemptId },
    data: { binding, email, password: TEST_PASSWORD },
  })
  expect(login.status()).toBe(200)
  const issued = invitationFlowAuthResponseSchema.parse(await login.json())
  expect(issued.binding.sessionBinding).not.toBeNull()
  const confirmed = await context.request.get(new URL(`${root}/context`, origin).href)
  expect(confirmed.status()).toBe(200)
  expect(invitationFlowContextResponseSchema.parse(await confirmed.json()).binding).toEqual(
    issued.binding
  )
  const admitted = await context.request.get(new URL('/api/auth/me', origin).href)
  expect(admitted.status()).toBe(200)
  expect((await admitted.json()).user.email).toBe(email)
  expect(membershipCount(email, invitation.org.id)).toBe('0')
  const anchor = (await context.cookies(origin)).find(
    (cookie) => cookie.name === 'amcore_browser_context'
  )
  expect(Boolean(anchor)).toBe(true)
  const replacement = uniqueEmail('issued-ack-replacement')
  await preparePasswordAccount(replacement, TEST_PASSWORD)
  await page.goto(new URL(productPath('/'), origin).href)
  await expect(page).toHaveURL(isProductHome)
  await signOutViaUi(page)
  await expect(page).toHaveURL(new URL(productPath('/login'), origin).href)
  expect((await context.request.get(new URL('/api/auth/me', origin).href)).status()).toBe(401)
  await loginViaUi(page, replacement, { origin })
  await expect(page).toHaveURL(isProductHome)
  const active = await context.request.get(new URL('/api/auth/me', origin).href)
  expect(active.status()).toBe(200)
  expect((await active.json()).user.email).toBe(replacement)
  const currentAnchor = (await context.cookies(origin)).find(
    (cookie) => cookie.name === 'amcore_browser_context'
  )
  expect(Boolean(currentAnchor && currentAnchor.value === anchor?.value)).toBe(true)

  const ack = await context.request.post(
    new URL(`${root}/auth-handoffs/${issued.handoff.attemptId}/ack`, origin).href,
    { headers, data: { binding: issued.binding } }
  )
  expect(ack.status()).toBe(409)
  expect((await ack.json()).errorCode).toBe('INVITE_FLOW_CHANGED')
  expect(membershipCount(email, invitation.org.id)).toBe('0')
  const afterReplay = await context.request.get(new URL('/api/auth/me', origin).href)
  expect(afterReplay.status()).toBe(200)
  expect((await afterReplay.json()).user.email).toBe(replacement)
})
