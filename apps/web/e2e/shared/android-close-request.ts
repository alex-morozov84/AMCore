import { expect, type Page } from '@playwright/test'

declare global {
  interface Window {
    requestAndroidClose?: () => boolean
  }
}

/** Deliver the platform close signal through the native watcher in Chromium. */
export async function installAndroidCloseProbe(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: navigator.userAgent + ' Android' })
    type Watcher = EventTarget & { requestClose(): void; destroy(): void }
    const host = window as Window & { CloseWatcher?: new () => Watcher }
    const NativeWatcher = host.CloseWatcher
    if (!NativeWatcher) throw new Error('Chromium CloseWatcher is required for this probe')
    const watchers = new Set<Watcher>()
    host.CloseWatcher = class extends NativeWatcher {
      constructor() {
        super()
        watchers.add(this)
        this.addEventListener('close', () => watchers.delete(this), { once: true })
      }

      override destroy() {
        watchers.delete(this)
        super.destroy()
      }
    }
    window.requestAndroidClose = () => {
      const current = [...watchers].at(-1)
      current?.requestClose()
      return Boolean(current)
    }
  })
}

export async function androidClose(page: Page, requests = 1) {
  const handled = await page.evaluate((count) => {
    return Array.from({ length: count }, () => window.requestAndroidClose?.())
  }, requests)
  expect(handled, 'Each system request should have an active CloseWatcher').toEqual(
    Array.from({ length: requests }, () => true)
  )
}
