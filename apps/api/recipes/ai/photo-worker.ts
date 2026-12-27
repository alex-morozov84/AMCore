import { createHash } from 'node:crypto'
import { addAbortSignal } from 'node:stream'
import { isDeepStrictEqual as same } from 'node:util'

import { z } from 'zod'

import type { AiUsage } from '../../src/infrastructure/ai/gateway/ai-gateway.types.js'
import type { ModelGateway } from '../../src/infrastructure/ai/gateway/model-gateway.service.js'
import { providerReceipt } from '../../src/infrastructure/ai/gateway/provider-receipt.js'
import { retryHint } from '../../src/infrastructure/ai/gateway/providers/provider-retry-hint.js'
import { multimodalUntrustedPolicy } from '../../src/infrastructure/ai/guardrails/trust-boundary.builder.js'
import { aiExecutionDescriptorSchema } from '../../src/infrastructure/ai/registry/ai-execution-descriptor.js'
import type { AiModelRegistry } from '../../src/infrastructure/ai/registry/ai-model-registry.service.js'
import type { AiUsageLedgerService } from '../../src/infrastructure/ai/usage/ai-usage-ledger.service.js'
import type { StorageService } from '../../src/infrastructure/storage/index.js'
import type { PrismaService } from '../../src/prisma/index.js'

import { type Action, check, type Copy, current, lockedAction, policy } from './photo-commands.js'

interface Services {
  db: PrismaService
  registry: AiModelRegistry
  storage: StorageService
  gateway: ModelGateway
  ledger: AiUsageLedgerService
}
export type Target = Pick<Action, 'owner' | 'item' | 'id'>
const schema = z.strictObject({ year: z.number().int().nullable() })
const system = [
  multimodalUntrustedPolicy(),
  'Read the year printed on this object. Use null if missing, unclear or contradictory.',
].join('\n')

async function load(
  storage: StorageService,
  photo: Copy,
  signal: AbortSignal
): Promise<{ type: 'image'; mediaType: string; data: Buffer }> {
  signal.throwIfAborted()
  const stream = addAbortSignal(
    signal,
    await storage.downloadStream(`photo-demo/${photo.id}/${photo.digest}.png`)
  )
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of stream) {
    check(Buffer.isBuffer(chunk))
    size += chunk.length
    check(size <= photo.bytes)
    chunks.push(chunk)
  }
  const data = Buffer.concat(chunks)
  check(size === photo.bytes && createHash('sha256').update(data).digest('hex') === photo.digest)
  return { type: 'image' as const, mediaType: 'image/png', data }
}

// The manifest contains only trusted, decoded PNG derivatives. No user-supplied paths.
async function prepare(
  db: PrismaService,
  target: Target
): Promise<{ action: Action; ms: number } | undefined> {
  const { owner, item, id } = target
  return db.$transaction(async (tx) => {
    const { account, row, action } = await lockedAction(tx, owner, item, id)
    if (action.state !== 'queued') return
    check(account?.enabled && account.transfer && current(row, action) && action.profile === 1)
    check(action.photos.reduce((n, p) => n + p.bytes, 0) <= 768 * 1024)
    const [start] = await tx.$queryRaw<
      { ms: number }[]
    >`UPDATE photo_demo.analysis SET reads=reads+1
      WHERE id=${id} AND reads<3 AND deadline > clock_timestamp()
      RETURNING floor(extract(epoch from (deadline-clock_timestamp()))*1000)::int AS ms`
    if (!start || start.ms <= 0) return
    return { action, ms: start.ms }
  })
}

async function admit(
  { db, registry }: Services,
  prepared: Action,
  signal: AbortSignal
): Promise<void> {
  const { owner, item, id, execution } = prepared
  await db.$transaction(async (tx) => {
    const { account, row, action } = await lockedAction(tx, owner, item, id)
    check(account?.enabled && account.transfer && current(row, action))
    check(
      action.profile === 1 &&
        same(action.photos, prepared.photos) &&
        same(action.execution, execution)
    )
    check(same(execution, await policy(tx, registry, execution.modelSlug)))
    signal.throwIfAborted()
    // Unresolved calls continue to occupy a slot after the rolling day ends.
    const changed =
      await tx.$executeRaw`UPDATE photo_demo.analysis SET state='sent', admitted=clock_timestamp()
      WHERE id=${id} AND state='queued' AND NOT cancelled AND deadline>clock_timestamp()
      AND EXISTS (SELECT FROM photo_demo.account a WHERE a.owner=${owner} AND a.resume_at<=clock_timestamp()
        AND a.daily > (SELECT count(*) FROM photo_demo.analysis
          WHERE owner=a.owner AND (state IN ('sent','unknown') OR admitted>=clock_timestamp()-interval '24 hours')))`
    check(changed === 1)
  })
}

interface Observation {
  usage?: AiUsage
  draft?: z.infer<typeof schema>
  cooldown?: number
}

// Re-enter only this transaction after lost acknowledgement. Never replay the model call.
export async function settle(
  { db, ledger }: Services,
  target: Target,
  observed: Observation
): Promise<void> {
  const { owner, item, id } = target
  return db.$transaction(async (tx) => {
    const { account, row, action } = await lockedAction(tx, owner, item, id)
    if (action.ledger || !['sent', 'unknown'].includes(action.state)) return
    if (observed.cooldown !== undefined) {
      await tx.$executeRaw`UPDATE photo_demo.account SET resume_at=greatest(resume_at,
        CASE WHEN ${observed.cooldown}::int < 0 THEN 'infinity'::timestamptz
        ELSE clock_timestamp()+make_interval(secs=>${observed.cooldown}::int) END) WHERE owner=${owner}`
    }
    if (!observed.usage) {
      await tx.$executeRaw`UPDATE photo_demo.analysis SET state='unknown' WHERE id=${id}`
      return
    }
    const ledgerId = await ledger.recordTx(tx, {
      modelSlug: action.execution.modelSlug,
      usage: observed.usage,
      context: { userId: owner },
    })
    const publish =
      action.state === 'sent' &&
      account?.enabled &&
      account.transfer &&
      !action.cancelled &&
      current(row, action) &&
      observed.draft !== undefined
    await tx.$executeRaw`UPDATE photo_demo.analysis SET ledger=${ledgerId},
      state=CASE WHEN cancelled THEN 'cancelled'
        WHEN ${publish === true} AND deadline>clock_timestamp() THEN 'draft' ELSE 'rejected' END
      WHERE id=${id}`
    if (publish)
      await tx.$executeRaw`UPDATE photo_demo.analysis SET suggestion=${observed.draft?.year ?? null}
      WHERE id=${id} AND state='draft'`
  })
}

async function invoke(
  services: Services,
  action: Action,
  signal: AbortSignal
): Promise<Observation> {
  const execution = aiExecutionDescriptorSchema.parse(action.execution)
  const content = []
  for (const photo of action.photos) content.push(await load(services.storage, photo, signal))
  let admitted = false
  try {
    const result = await services.gateway.generateObject(
      {
        execution,
        system,
        messages: [{ role: 'user', content }],
        recordUsage: false,
        maxOutputTokens: Math.min(96, execution.maxOutputTokens ?? 96),
        abortSignal: signal,
        beforeDispatch: async () => {
          await admit(services, action, signal)
          admitted = true
        },
      },
      schema
    )
    const parsed = schema.safeParse(result.object)
    const year = parsed.data?.year
    const usable =
      result.receipt?.finishReason === 'stop' &&
      parsed.success &&
      (year === null || (year !== undefined && year >= 1 && year <= 9999))
    return usable ? { usage: result.usage, draft: parsed.data } : { usage: result.usage }
  } catch (error) {
    // Admission may have committed even if the caller lost the acknowledgement.
    if (!admitted) throw new Error('analysis_admission_unconfirmed')
    const usage = providerReceipt(error)?.usage
    const hint = retryHint(error)
    return { usage, cooldown: hint && (hint.kind === 'relative' ? hint.seconds : -1) }
  }
}

// One slot per worker instance, with a bounded retry for local finalization only.
export class PhotoWorker {
  private busy = false
  constructor(private readonly services: Services) {}

  async run(target: Target, shutdown: AbortSignal): Promise<void> {
    if (this.busy || shutdown.aborted) return
    this.busy = true
    try {
      const prepared = await prepare(this.services.db, target)
      if (!prepared) return
      const signal = AbortSignal.any([shutdown, AbortSignal.timeout(prepared.ms)])
      const observed = await invoke(this.services, prepared.action, signal)
      try {
        await settle(this.services, target, observed)
      } catch {
        await settle(this.services, target, observed)
      }
    } finally {
      this.busy = false
    }
  }
}

// A crashed worker may have sent the request even when its ledger is empty.
export function expire(db: PrismaService): Promise<number> {
  return db.$executeRaw`UPDATE photo_demo.analysis SET
    state=CASE WHEN state='sent' THEN 'unknown' ELSE 'rejected' END
    WHERE state IN ('queued','sent') AND deadline<=clock_timestamp()`
}
