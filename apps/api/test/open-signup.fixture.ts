import { jest } from '@jest/globals'

import * as shared from '@amcore/shared'

import { type E2ETestContext, setupE2ETest } from './helpers.js'

// Only for upstream signup contracts. Product admission tests use their own compiled settings.
export function selectOpenSignup(): void {
  jest.unstable_mockModule('@amcore/shared', () => ({
    ...shared,
    PRODUCT_ACCESS: { ...shared.PRODUCT_ACCESS, signup: { mode: 'configurable' } },
  }))
}

/** Choose both inputs before the application validates its environment, even with inherited false. */
export async function setupWithOpenSignup(): Promise<E2ETestContext> {
  const previous = process.env.AUTH_PUBLIC_SIGNUP_ENABLED
  try {
    selectOpenSignup()
    process.env.AUTH_PUBLIC_SIGNUP_ENABLED = 'true'
    return await setupE2ETest()
  } finally {
    if (previous === undefined) delete process.env.AUTH_PUBLIC_SIGNUP_ENABLED
    else process.env.AUTH_PUBLIC_SIGNUP_ENABLED = previous
    jest.unstable_unmockModule('@amcore/shared')
  }
}
