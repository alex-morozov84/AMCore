import { z } from 'zod'

import { BROWSER_SESSION_MAX_CONFIG_DAYS } from '@amcore/shared'

import { accessFlag } from './product-access.js'

// JWT sessions, step-up recent-auth window, and legacy RBAC setting.
export const authEnv = z.object({
  // Optional while prepared; activation requires a configured dedicated keyring.
  MFA_ACTIVE_KEY_ID: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,64}$/)
    .optional(),
  MFA_ENCRYPTION_KEYS: z.string().optional(),
  PASSKEYS_CONFIGURED: z.stringbool().default(false),
  AUTH_PUBLIC_SIGNUP_ENABLED: accessFlag('signup'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_ACCESS_EXPIRATION: z.string().default('15m'),
  JWT_REFRESH_DAYS: z.coerce.number().int().min(1).max(365).default(7),
  BROWSER_SESSION_ACCESS_SECONDS: z.coerce.number().int().min(60).default(900),
  BROWSER_SESSION_IDLE_MINUTES: z.coerce.number().int().min(1).max(525600).default(43200),
  BROWSER_SESSION_MAX_DAYS: z.coerce
    .number()
    .int()
    .min(1)
    .max(BROWSER_SESSION_MAX_CONFIG_DAYS)
    .default(180),
  PLATFORM_SESSION_ACCESS_SECONDS: z.coerce.number().int().min(60).default(600),
  PLATFORM_SESSION_IDLE_MINUTES: z.coerce.number().int().min(1).max(525600).default(60),
  PLATFORM_SESSION_MAX_DAYS: z.coerce
    .number()
    .int()
    .min(1)
    .max(BROWSER_SESSION_MAX_CONFIG_DAYS)
    .default(1),
  // OB-06b / ADR-037: step-up recent-auth window (seconds). Destructive admin ops
  // require the session to have been (re)authenticated within this window.
  STEP_UP_MAX_AGE_SECONDS: z.coerce.number().int().min(1).default(600),
  // Deprecated compatibility input: zero and positive values are ignored.
  RBAC_ACLV_CACHE_TTL_MS: z.coerce.number().int().min(0).default(0),
})
