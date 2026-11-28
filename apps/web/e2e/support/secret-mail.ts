import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

import { expect, type Page } from '@playwright/test'

import { activeTarget } from './managed-target.mjs'

export class SecretMailError extends Error {}

/** Real rendered fixture mail; never attach its contents or token-bearing URL to reports. */
export async function openSecretMail(
  page: Page,
  email: string,
  route: 'invite/accept' | 'verify-email' | 'reset-password',
  selectedOrigin?: string,
  expected?: { pathname: string; phrase?: string }
) {
  const m = activeTarget()
  const origin = selectedOrigin ?? m.origins.product
  if (![m.origins.product, m.origins.staff].includes(origin))
    throw new Error('Unowned mail destination')
  let content = ''
  try {
    await expect
      .poll(
        () => {
          try {
            const raw = execFileSync(
              process.execPath,
              [resolve(m.snapshot, 'scripts/stand/setup-mail-consume.mjs')],
              {
                input: JSON.stringify({ to: email }),
                encoding: 'utf8',
                maxBuffer: 262144,
                timeout: 20000,
                stdio: ['pipe', 'pipe', 'pipe'],
                env: {
                  NODE_ENV: 'test',
                  PATH: process.env.PATH,
                  HOME: process.env.HOME,
                  AMCORE_STAND_MANIFEST: process.env.AMCORE_STAND_MANIFEST,
                  AMCORE_STAND_TOKEN: process.env.AMCORE_STAND_TOKEN,
                },
              }
            )
            const value = JSON.parse(raw)
            content = `${value.text}\n${value.html}`
            return !expected?.phrase || content.includes(expected.phrase)
          } catch {
            return false
          }
        },
        { timeout: 15000, message: 'Expected owned rendered fixture mail' }
      )
      .toBe(true)
  } catch {
    throw new SecretMailError('Rendered fixture mail unavailable')
  }
  const urls = content.match(/https?:\/\/[^\s<>"']+/g) ?? []
  const links = urls
    .map((candidate) => URL.parse(candidate.replaceAll('&amp;', '&')))
    .filter(
      (candidate): candidate is URL =>
        candidate?.origin === origin &&
        candidate.pathname.endsWith(`/${route}`) &&
        candidate.searchParams.size === 1 &&
        candidate.searchParams.has('token')
    )
  if (links.length === 0)
    throw new SecretMailError('Owned action link missing from rendered fixture mail')
  const url = expected ? links.find((link) => link.pathname === expected.pathname) : links[0]
  if (!url) throw new SecretMailError('Rendered fixture mail uses the wrong action path')
  try {
    await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  } catch {
    throw new SecretMailError('Navigation to the rendered fixture mail link failed')
  }
}
