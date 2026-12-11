import assert from 'node:assert/strict'

import { z } from 'zod'

// Historical reader: AMCore v0.13.4 (e93cba2088685dbf0f1f765abc3169c8d2296d3d).
// Schema: packages/shared/src/schemas/admin-support-mail.ts (response dependencies only).
// Caller: apps/web/src/shared/api/console-api.ts (getSupportMailStatus).
const SUPPORT_MAIL_KINDS = ['email_verification', 'password_recovery'] as const
const SUPPORT_MAIL_OUTCOMES = [
  'in_progress',
  'accepted',
  'simulated',
  'refused',
  'not_started',
  'unknown',
] as const
const SUPPORT_MAIL_REASONS = [
  'deadline',
  'render_failed',
  'provider_failure',
  'auth',
  'invalid_sender',
  'invalid_request',
  'rate_limit',
  'quota',
  'superseded',
  'admission_changed',
  'precheck',
  'expired',
  'unavailable',
] as const
const supportMailKindSchema = z.enum(SUPPORT_MAIL_KINDS)
const supportMailAttemptIdSchema = z.uuid()
const instant = z.iso.datetime()
const fact = z.strictObject({
  evidence: z.enum(['stored', 'derived']),
  attemptId: supportMailAttemptIdSchema,
  kind: supportMailKindSchema,
  outcome: z.enum(SUPPORT_MAIL_OUTCOMES),
  tokenIssued: z.boolean(),
  provider: z.enum(['resend', 'mock']),
  reason: z.enum(SUPPORT_MAIL_REASONS).nullable(),
  attemptedAt: instant,
  settledAt: instant.nullable(),
  readUntil: instant,
})
const supportMailActionSchema = z.strictObject({
  kind: supportMailKindSchema,
  available: z.boolean(),
  unavailableReason: z
    .enum([
      'already_verified',
      'no_password',
      'mock_in_production',
      'transport_unavailable',
      'cooldown',
      'limit',
    ])
    .nullable(),
  retryAfterSeconds: z.number().int().nonnegative(),
  latest: fact.nullable(),
  resultExpired: z.boolean(),
})
const supportMailStatusSchema = z.strictObject({
  serverNow: instant,
  provider: z.enum(['resend', 'mock']),
  actions: z.array(supportMailActionSchema).length(2),
})

const statusWithTagsSchema = supportMailStatusSchema.extend({
  actions: z
    .array(supportMailActionSchema.extend({ tags: z.array(z.string()).optional() }))
    .length(2),
})
type StatusWithTags = z.input<typeof statusWithTagsSchema>

const action = {
  available: true,
  unavailableReason: null,
  retryAfterSeconds: 0,
  latest: null,
  resultExpired: false,
}
const original = {
  serverNow: '2026-01-01T00:00:00Z',
  provider: 'mock',
  actions: [
    { ...action, kind: 'email_verification' },
    { ...action, kind: 'password_recovery' },
  ],
} satisfies StatusWithTags
const extended = {
  ...original,
  actions: [{ ...original.actions[0], tags: ['example'] }, original.actions[1]],
}

function respond(
  query: URLSearchParams,
  data: StatusWithTags,
  beforeValidation = (selected: StatusWithTags) => selected
) {
  const includeTags = query.get('includeTags') === 'true'
  const schema = includeTags ? statusWithTagsSchema : supportMailStatusSchema
  const actions = data.actions.map(({ tags, ...fields }) =>
    includeTags ? { ...fields, tags } : fields
  )
  return JSON.stringify(schema.parse(beforeValidation({ ...data, actions })))
}

const readOld = (json: string) => supportMailStatusSchema.parse(JSON.parse(json))
const readNew = (json: string) => statusWithTagsSchema.parse(JSON.parse(json))

function rejectsExtraActionField(error: unknown, key: string) {
  return (
    error instanceof z.ZodError &&
    error.issues.some(
      (issue) =>
        issue.code === 'unrecognized_keys' &&
        issue.path.join('.') === 'actions.0' &&
        issue.keys.length === 1 &&
        issue.keys[0] === key
    )
  )
}

assert.deepEqual(readOld(JSON.stringify(original)), original)
console.log('PASS: The previous reader accepts the original list.')

const incompatibleJson = JSON.stringify(extended)
assert.deepEqual(readNew(incompatibleJson), extended)
assert.throws(
  () => readOld(incompatibleJson),
  (error) => rejectsExtraActionField(error, 'tags')
)
console.log('PASS: The previous reader rejects the entire list with tags.')

const defaultQuery = new URLSearchParams()
const tagsQuery = new URLSearchParams('includeTags=true')
assert.deepEqual(readOld(respond(defaultQuery, extended)), original)
assert.deepEqual(readNew(respond(tagsQuery, extended)), extended)
console.log('PASS: Both requests return the expected full list.')

for (const query of [defaultQuery, tagsQuery]) {
  assert.throws(
    () =>
      respond(query, extended, (selected) => ({
        ...selected,
        actions: [{ ...selected.actions[0], unexpected: true }, ...selected.actions.slice(1)],
      })),
    (error) => rejectsExtraActionField(error, 'unexpected')
  )
}
console.log('PASS: Server validation rejects an unexpected field in both formats.')
