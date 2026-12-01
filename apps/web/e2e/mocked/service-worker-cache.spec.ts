import { expect, test } from '@playwright/test'

test.use({ serviceWorkers: 'allow' })

test('activation preserves product caches and offline icons use the current AMCore cache', async ({
  context,
  page,
}) => {
  await page.goto('/robots.txt')
  const names = ['amcore-v2-catalog', 'amcore-v1', 'amcore-v2']

  const result = await page.evaluate(async (names) => {
    // CacheStorage searches in creation order when no cache name is specified.
    for (const name of names) await caches.open(name)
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

  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true)
  const icon = '/icons/icon-192x192.png'
  await page.evaluate(async (url) => {
    await (await caches.open('amcore-v2-catalog')).put(url, new Response('product icon'))
    await (await caches.open('amcore-v2')).put(url, new Response('AMCore icon'))
  }, icon)

  await context.setOffline(true)
  const response = await page.evaluate(async (url) => {
    const offline = await fetch(url)
    const product = await caches.match(url, { cacheName: 'amcore-v2-catalog' })
    return { status: offline.status, icon: await offline.text(), product: await product?.text() }
  }, icon)

  expect(response).toEqual({ status: 200, icon: 'AMCore icon', product: 'product icon' })
})
