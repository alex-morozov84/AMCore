import { expect, type Page, type Response } from '@playwright/test'

export async function observeCspViolations(page: Page): Promise<string[]> {
  const violations: string[] = []
  await page.exposeFunction('__reportCspViolation', (detail: string) => violations.push(detail))
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      // @ts-expect-error -- registered with exposeFunction in the test
      window.__reportCspViolation(event.violatedDirective)
    })
  })
  return violations
}

export async function expectDocumentCsp(response: Response | null, expectedUrl: URL) {
  if (!response) throw new Error('Expected a document response for the CSP check')
  expect(response.status()).toBe(200)
  expect(response.url()).toBe(expectedUrl.href)

  const policy = response.headers()['content-security-policy']
  if (!policy) throw new Error('Expected an enforcing Content-Security-Policy response header')
  const directives = policy.split(';').map((directive) => directive.trim())
  const scriptPolicy = ['script-src-elem', 'script-src', 'default-src']
    .map((name) => directives.find((directive) => directive.split(/\s+/, 1)[0] === name))
    .find(Boolean)
  const nonce = scriptPolicy?.match(/'nonce-([^']+)'/)?.[1]
  expect(nonce, 'script policy has a nonce').toBeTruthy()

  const scriptTags = (await response.text()).match(/<script\b[^>]*>/gi) ?? []
  expect(scriptTags.length).toBeGreaterThan(0)
  expect(
    scriptTags.filter((tag) => tag.match(/\snonce\s*=\s*(['"])(.*?)\1/i)?.[2] !== nonce).length,
    'all scripts carry the nonce from the document policy'
  ).toBe(0)
}
