import { expect, test } from '@playwright/test'

test.use({ serviceWorkers: 'allow' })

test('activation removes only obsolete AMCore caches', async ({ page }) => {
  await page.goto('/robots.txt')
  const names = ['amcore-v1', 'amcore-v2', 'amcore-v2-catalog']

  const result = await page.evaluate(async (names) => {
    await Promise.all(names.map((name) => caches.open(name)))
    const before = await caches.keys()
    const registration = await navigator.serviceWorker.register('/sw.js')
    const worker = registration.installing ?? registration.waiting ?? registration.active
    if (!worker) throw new Error('Missing service worker')
    await new Promise<void>((resolve, reject) => {
      const check = () => {
        if (worker.state === 'activated') resolve()
        if (worker.state === 'redundant') reject(new Error('Service worker became redundant'))
      }
      worker.addEventListener('statechange', check)
      check()
    })
    return { before, after: await caches.keys() }
  }, names)

  expect(result.before).toEqual(expect.arrayContaining(names))
  expect(result.after).not.toContain('amcore-v1')
  expect(result.after).toContain('amcore-v2')
  expect(result.after).toContain('amcore-v2-catalog')
})
