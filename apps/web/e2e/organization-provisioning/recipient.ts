import {
  type CatalogueLocale,
  DEFAULT_LOCALE,
  localePathPrefix,
  productAdminPath,
} from '@amcore/shared'
import { type Browser, expect } from '@playwright/test'

import { emailMessages } from '../../../api/src/infrastructure/email/messages'
import type messages from '../../messages/en.json'
import { guardedSql } from '../support/managed-target.mjs'
import { SETUP_PASSWORD } from '../support/organization-setup'

import { openProvisioningMail } from './mailbox'

type Messages = typeof messages
/** Verify actual rendered mail in a separate recipient browser; never fabricate mailbox proof. */
export async function acceptAdministrator(
  browser: Browser,
  email: string,
  organization: string,
  messages: Messages,
  origin?: string,
  registrationLocale?: CatalogueLocale
): Promise<string> {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    locale: DEFAULT_LOCALE,
    serviceWorkers: 'block',
  })
  try {
    const page = await context.newPage()
    const failures: Array<{ action: string; status: number; errorCode?: string }> = []
    page.on('response', async (response) => {
      const path = new URL(response.url()).pathname
      if (!path.includes('/invitation-flows/')) return
      const body = await response.json().catch(() => ({}))
      failures.push({
        action: path.split('/').at(-1)!,
        status: response.status(),
        errorCode: body.errorCode,
      })
    })
    const invitation = registrationLocale
      ? {
          pathname: localePathPrefix(DEFAULT_LOCALE) + productAdminPath('/invite/accept'),
          phrase: emailMessages[DEFAULT_LOCALE]['orgInvite.ctaSignUp'],
        }
      : undefined
    await openProvisioningMail(page, email, 'invite/accept', origin, invitation)
    if (registrationLocale && registrationLocale !== DEFAULT_LOCALE) {
      const formUrl = new URL(page.url())
      const defaultPrefix = localePathPrefix(DEFAULT_LOCALE)
      expect(formUrl.pathname.startsWith(`${defaultPrefix}/`)).toBe(true)
      formUrl.pathname =
        localePathPrefix(registrationLocale) + formUrl.pathname.slice(defaultPrefix.length)
      await page.goto(formUrl.href)
    }
    const consent = messages.invitationRecipient
    await expect(page.getByRole('heading', { name: consent.signInTitle })).toBeVisible()
    await page.getByRole('tab', { name: messages.auth.register, exact: true }).click()
    const registration = page.getByRole('tabpanel', { name: messages.auth.register, exact: true })
    await registration.getByLabel(messages.auth.password, { exact: true }).fill(SETUP_PASSWORD)
    await registration.getByRole('button', { name: messages.auth.register, exact: true }).click()
    try {
      await expect(page.getByRole('heading', { name: consent.verifyTitle })).toBeVisible()
    } catch {
      throw new Error(`Recipient verification not reached: ${JSON.stringify(failures)}`)
    }
    const userId = guardedSql('SELECT id FROM core.users WHERE "emailCanonical"=:\'email\';', {
      email,
    }).trim()
    expect(
      guardedSql('SELECT count(*) FROM core.org_members WHERE "userId"=:\'id\';', {
        id: userId,
      }).trim()
    ).toBe('0')
    if (registrationLocale)
      expect(
        guardedSql(`SELECT locale FROM core.users WHERE id = :'id';`, { id: userId }).trim()
      ).toBe(registrationLocale)
    const verification = await context.newPage()
    const expectedMail = registrationLocale
      ? {
          pathname: localePathPrefix(registrationLocale) + productAdminPath('/verify-email'),
          phrase: emailMessages[registrationLocale]['emailVerification.title'],
        }
      : undefined
    await openProvisioningMail(verification, email, 'verify-email', origin, expectedMail)
    await expect(
      verification.getByText(messages.auth.verifyEmailSuccess, { exact: true })
    ).toBeVisible()
    expect(
      guardedSql('SELECT count(*) FROM core.org_members WHERE "userId"=:\'id\';', {
        id: userId,
      }).trim()
    ).toBe('0')
    await page.getByRole('button', { name: consent.checkVerification, exact: true }).click()
    await expect(
      page.getByRole('heading', {
        name: consent.consentTitle.replace('{organization}', organization),
        exact: true,
      })
    ).toBeVisible()
    await page.getByRole('button', { name: consent.accept, exact: true }).click()
    await expect(page.getByRole('heading', { name: consent.joinedTitle })).toBeVisible()
    return userId
  } finally {
    await context.close()
  }
}
