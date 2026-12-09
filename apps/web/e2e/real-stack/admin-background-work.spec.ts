import { expect, test } from '@playwright/test'

import { installAndroidCloseProbe } from '../shared/android-close-request'
import {
  backgroundWorkBoardStatesJourney,
  backgroundWorkDegradedJourney,
  backgroundWorkRetryAfterJourney,
} from '../shared/background-work-intercepted-journeys'
import {
  backgroundWorkJourney,
  queueBoardJourney,
  queueBoardReadOnlyLabel,
} from '../shared/background-work-journey'
import { requirePathConsole } from '../shared/console-applicability'
import { consolePath, isProductHome, messages } from '../shared/product-settings'
import { settingsProof } from '../support/runtime-settings-proof'

import { setSystemRole } from './admin-helpers'
import { loginViaUi, signInPreparedAccount, uniqueEmail } from './helpers'

requirePathConsole()

const URL = consolePath('/background-work')

async function signInAsOperator(page: Parameters<typeof signInPreparedAccount>[0], label: string) {
  const email = uniqueEmail(label)
  await signInPreparedAccount(page, email)
  await expect(page).toHaveURL(isProductHome)
  setSystemRole(email, 'SUPER_ADMIN')
  await page.context().clearCookies()
  await loginViaUi(page, email)
  await expect(page).toHaveURL(isProductHome)
}

test('path-mode Background work: first snapshot, live refresh, manual refresh, responsive and accessible', async ({
  page,
}) => {
  test.setTimeout(180_000)
  await installAndroidCloseProbe(page)
  await signInAsOperator(page, 'admin-background-work')
  await backgroundWorkJourney(page, URL, { android: true })
})

test('path-mode Background work: unreadable queues are data, not empty, and back off', async ({
  page,
}) => {
  test.setTimeout(180_000)
  await signInAsOperator(page, 'admin-background-work-degraded')
  await backgroundWorkDegradedJourney(page, URL)
})

test('path-mode Background work: a short Retry-After frees manual Refresh before the automatic backoff ends', async ({
  page,
}) => {
  test.setTimeout(180_000)
  await signInAsOperator(page, 'admin-background-work-retry-after')
  await backgroundWorkRetryAfterJourney(page, URL)
})

test('path-mode queue board: opens from the Console session, read-only, nothing hidden leaks', async ({
  page,
}) => {
  test.setTimeout(240_000)
  await signInAsOperator(page, 'admin-queue-board')
  await queueBoardJourney(page, { pageUrl: URL, boardPath: '/api/console/bull-board' })
})

test('path-mode queue board entry follows the live summary: failed open, disabled, enabled again', async ({
  page,
}) => {
  test.setTimeout(180_000)
  await signInAsOperator(page, 'admin-queue-board-states')
  await backgroundWorkBoardStatesJourney(page, URL)
})

test('path-mode queue board: an ordinary user and a signed-out visitor get a plain 404', async ({
  page,
  request,
}) => {
  const signedOut = await request.get('/api/console/bull-board/', {
    headers: { accept: 'text/html' },
  })
  expect(signedOut.status()).toBe(404)
  const email = uniqueEmail('admin-queue-board-user')
  await signInPreparedAccount(page, email)
  await expect(page).toHaveURL(isProductHome)
  const response = await page.goto('/api/console/bull-board/')
  expect(response?.status()).toBe(404)
  await expect(page.getByText(queueBoardReadOnlyLabel, { exact: true })).toHaveCount(0)
  // The generic product proxy never reaches the board either.
  const viaProxy = await page.request.get('/api/admin/queues/api/queues')
  expect([401, 404]).toContain(viaProxy.status())
  expect(await viaProxy.text()).not.toContain('"queues"')
})

test('path-mode Background work: an ordinary user never sees it', async ({ page }) => {
  const email = uniqueEmail('admin-background-work-user')
  await signInPreparedAccount(page, email)
  await expect(page).toHaveURL(isProductHome)
  const response = await page.goto(URL)
  expect(response?.status()).toBe(404)
  await expect(
    page.getByRole('heading', { name: messages.console.backgroundWork.title })
  ).toHaveCount(0)
  await expect(
    page.getByRole('table', { name: messages.console.backgroundWork.tableLabel })
  ).toHaveCount(0)
})

test('path-mode Background work shows no rows while Redis stalls and recovers afterwards', async ({
  page,
}) => {
  test.setTimeout(240_000)
  await signInAsOperator(page, 'admin-background-work-outage')
  settingsProof('pause-redis') // CLIENT PAUSE 40000 ALL on the stand's own Redis
  // Session admission is bounded: the request must ANSWER (no swallowed hang or failure) with the
  // generic temporary state, and nothing identity-bearing or queue-related may be rendered.
  const response = await page.request.get(URL, { timeout: 8_000 })
  const body = await response.text()
  expect(body).toContain(messages.common.temporarilyUnavailable)
  expect(body).not.toContain('data-slot="table"')
  expect(body).not.toContain('data-sidebar')
  // After the stall ends the screen works again without any manual intervention.
  await expect(async () => {
    await page.goto(URL)
    await expect(
      page.getByRole('table', { name: messages.console.backgroundWork.tableLabel })
    ).toBeVisible()
  }).toPass({ timeout: 90_000, intervals: [2_000, 5_000] })
})
