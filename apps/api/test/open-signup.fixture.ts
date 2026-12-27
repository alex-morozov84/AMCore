import { jest } from '@jest/globals'

import * as shared from '@amcore/shared'

// Only for upstream signup contracts. Product admission tests use their own compiled settings.
export function selectOpenSignup(): void {
  jest.unstable_mockModule('@amcore/shared', () => ({
    ...shared,
    PRODUCT_ACCESS: { ...shared.PRODUCT_ACCESS, signup: { mode: 'configurable' } },
  }))
}
