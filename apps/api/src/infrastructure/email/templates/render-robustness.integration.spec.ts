import { render } from '@react-email/render'
import { describe, expect, it } from 'vitest'

import { DEFAULT_LOCALE, SERVED_LOCALES } from '@amcore/shared'

import { emailMessages, type Locale } from '../messages'

import { EmailVerificationEmail } from './email-verification'
import { NotificationEmail } from './notification'
import { OrgInviteEmail } from './org-invite'
import { PasswordResetEmail } from './password-reset'
import { WelcomeEmail } from './welcome'

declare const DOMParser: typeof import('happy-dom').DOMParser

type RenderCase = {
  name: string
  namespace: string
  build: (locale?: Locale) => Parameters<typeof render>[0]
  messageId: keyof (typeof emailMessages)[Locale]
}

const notificationTitle = 'Account event'
const notificationBody = 'The account event details.'

const cases: RenderCase[] = [
  {
    name: 'welcome',
    namespace: 'welcome',
    build: (locale) => WelcomeEmail({ name: 'Иван', email: 'ivan@example.com', locale }),
    messageId: 'welcome.intro',
  },
  {
    name: 'password-reset',
    namespace: 'passwordReset',
    build: (locale) =>
      PasswordResetEmail({
        name: 'Иван',
        resetUrl: 'https://app.example.com/reset-password?token=abc',
        expiresInMinutes: 15,
        locale,
      }),
    messageId: 'passwordReset.title',
  },
  {
    name: 'email-verification',
    namespace: 'emailVerification',
    build: (locale) =>
      EmailVerificationEmail({
        name: 'Иван',
        verificationUrl: 'https://app.example.com/verify-email?token=xyz',
        expiresInHours: 48,
        locale,
      }),
    messageId: 'emailVerification.title',
  },
  {
    name: 'org-invite',
    namespace: 'orgInvite',
    build: (locale) =>
      OrgInviteEmail({
        orgName: 'Acme',
        inviterName: 'Alex',
        inviterEmail: 'alex@example.com',
        roleName: 'MEMBER',
        hasAccount: true,
        acceptUrl: 'https://app.example.com/invite/accept?token=abc',
        expiresInDays: 7,
        locale,
      }),
    messageId: 'orgInvite.ctaSignIn',
  },
  {
    name: 'notification',
    namespace: 'notification',
    build: (locale) =>
      NotificationEmail({ title: notificationTitle, body: notificationBody, locale }),
    messageId: 'notification.footer',
  },
]

const localeCases = [
  ...SERVED_LOCALES.map((locale) => ({ label: locale, locale })),
  { label: `default (${DEFAULT_LOCALE})`, locale: undefined },
]

const localeIds = (locale: Locale, namespace: string): string[] =>
  Object.keys(emailMessages[locale]).filter((id) => id.startsWith(`${namespace}.`))

describe('email templates — render robustness (EQS-08)', () => {
  describe.each(cases)('$name', ({ namespace, build, messageId }) => {
    it.each(localeCases)('renders localized HTML ($label)', async ({ locale }) => {
      const expectedLocale = locale ?? DEFAULT_LOCALE
      const html = await render(build(locale))
      const document = new DOMParser().parseFromString(html, 'text/html')
      const visibleText = Array.from(document.body.querySelectorAll('h1, p, a'), (element) =>
        element.textContent?.trim()
      )

      expect(visibleText).toContain(emailMessages[expectedLocale][messageId])
      expect(document.documentElement.lang, 'html.lang').toBe(expectedLocale)
      expect(document.body.lang, 'body.lang').toBe(expectedLocale)
      for (const id of localeIds(expectedLocale, namespace)) {
        expect(html, `unresolved message id "${id}" leaked into HTML`).not.toContain(id)
      }
    })

    it.each(SERVED_LOCALES)('produces a localized plaintext alternative (%s)', async (locale) => {
      const text = await render(build(locale), { plainText: true })
      // html-to-text uppercases headings and wraps long lines.
      const normalize = (value: string) => value.toLowerCase().replace(/\s+/g, ' ')

      expect(normalize(text)).toContain(normalize(emailMessages[locale][messageId]))
      expect(text).not.toMatch(/<[a-z!/][^>]*>/i)
      for (const id of localeIds(locale, namespace)) {
        expect(text.toLowerCase()).not.toContain(id.toLowerCase())
      }
    })
  })

  it('preserves the notification title and body supplied by the caller', async () => {
    const html = await render(
      NotificationEmail({ title: notificationTitle, body: notificationBody })
    )
    const document = new DOMParser().parseFromString(html, 'text/html')

    expect(document.body.querySelector('h1')?.textContent).toBe(notificationTitle)
    const paragraphs = Array.from(document.body.querySelectorAll('p'), (node) => node.textContent)
    expect(paragraphs).toContain(notificationBody)
  })
})
