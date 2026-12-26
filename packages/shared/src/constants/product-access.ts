import { z } from 'zod'

import settings from '../config/product-access.json'

const choice = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('configurable') }),
  z.strictObject({ mode: z.literal('closed'), reason: z.string().regex(/\S/) }),
])

export const productAccessSchema = z.strictObject({ signup: choice, organizationCreation: choice })
export const PRODUCT_ACCESS = productAccessSchema.parse(settings)
