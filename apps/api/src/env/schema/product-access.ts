import { z } from 'zod'

import { PRODUCT_ACCESS } from '@amcore/shared'

// Keep the constraint on the field. The setup CLI reuses just the organization shape.
export function accessFlag(
  key: keyof typeof PRODUCT_ACCESS
): z.ZodDefault<ReturnType<typeof z.stringbool>> {
  const configurable = PRODUCT_ACCESS[key].mode === 'configurable'
  return z
    .stringbool()
    .default(configurable)
    .refine(
      (enabled) => !enabled || configurable,
      `This build closes ${key}. Set this flag to false.`
    )
}
