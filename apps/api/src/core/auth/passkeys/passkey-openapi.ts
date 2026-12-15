import { z } from 'zod'

import { passwordLoginPendingSchema, passwordLoginResponseSchema } from '@amcore/shared'

import { createSchemaDto } from '../../../common/schemas/schema-dto.js'

export const PasskeyCapabilitiesResponse = createSchemaDto(
  z.object({
    enabled: z.boolean(),
    generation: z.number().int().nullable(),
    registrationMode: z.enum(['password', 'passkey']),
  }),
  'PasskeyCapabilitiesResponse'
)

export const PasskeyOptionsResponse = createSchemaDto(
  z.object({
    attemptId: z.uuid(),
    options: z.looseObject({ challenge: z.string() }),
  }),
  'PasskeyOptionsResponse'
)

export const PasskeyPendingResponse = createSchemaDto(
  passwordLoginPendingSchema,
  'PasskeyPendingResponse'
)
export const PasskeySignupResponse = createSchemaDto(
  passwordLoginResponseSchema,
  'PasskeySignupResponse'
)

const publicKey = z.object({
  id: z.uuid(),
  name: z.string(),
  rpId: z.string(),
  createdAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime().nullable(),
})

export const SavedPasskeyResponse = createSchemaDto(publicKey, 'SavedPasskeyResponse')

export const PasskeyInventoryResponse = createSchemaDto(
  z.object({
    enabled: z.boolean(),
    currentRpId: z.string().nullable(),
    hasPassword: z.boolean(),
    emailVerified: z.boolean(),
    limit: z.number().int().positive(),
    credentials: z.array(publicKey),
  }),
  'PasskeyInventoryResponse'
)

export const PasskeyProofResponse = createSchemaDto(
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('reauthenticate'), secondFactorMissing: z.boolean() }),
    z.object({ kind: z.literal('settings_confirmation'), secondFactorMissing: z.literal(true) }),
    z.object({ kind: z.literal('password') }),
    z.object({ kind: z.literal('revoke') }),
    z.object({
      kind: z.literal('add'),
      attemptId: z.uuid(),
      options: z.looseObject({ challenge: z.string() }),
    }),
  ]),
  'PasskeyProofResponse'
)

export type PasskeyCapabilities = z.infer<typeof PasskeyCapabilitiesResponse.schema>
export type PasskeyOptions = z.infer<typeof PasskeyOptionsResponse.schema>
export type SavedPasskey = z.infer<typeof SavedPasskeyResponse.schema>
export type PasskeyInventory = z.infer<typeof PasskeyInventoryResponse.schema>
export type PasskeyProofOutcome = z.infer<typeof PasskeyProofResponse.schema>
