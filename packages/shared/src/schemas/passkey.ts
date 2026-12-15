import { z } from 'zod'

import { loginSchema } from './auth'

export const passkeyNameSchema = z.string().trim().min(1).max(64)
export const passkeyAccountPasswordSchema = loginSchema.shape.password.max(128)
