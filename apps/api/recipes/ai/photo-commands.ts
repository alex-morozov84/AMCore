import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual as same } from 'node:util'

import { z } from 'zod'

import type { Prisma } from '../../src/generated/prisma/client.js'
import {
  type AiExecutionDescriptor,
  freezeAiModel,
} from '../../src/infrastructure/ai/registry/ai-execution-descriptor.js'
import type { AiModelRegistry } from '../../src/infrastructure/ai/registry/ai-model-registry.service.js'
import type { PrismaService } from '../../src/prisma/index.js'

type Tx = Prisma.TransactionClient
const name = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/)
const copy = z.strictObject({
  id: name,
  digest: z.hash('sha256'),
  bytes: z
    .int()
    .positive()
    .max(512 * 1024),
  width: z.int().positive().max(768),
  height: z.int().positive().max(768),
})
export type Copy = z.infer<typeof copy>
interface Item {
  owner: string
  revision: number
  generation: number
  copies: unknown
}
export interface Action {
  owner: string
  item: string
  id: string
  generation: number
  revision: number
  state: string
  cancelled: boolean
  photos: Copy[]
  execution: AiExecutionDescriptor
  ledger: string | null
  suggestion: number | null
  confirmation: string | null
  chosen: number | null
  profile: number
  reads: number
}
export function check(value: unknown): asserts value {
  if (!value) throw new Error('analysis_unavailable')
}

// All writers lock account, item (including its manifest), then action.
interface Scope {
  account: { enabled: boolean; transfer: boolean } | undefined
  row: Item | undefined
}
async function lock(tx: Tx, owner: string, item: string): Promise<Scope> {
  const [account] = await tx.$queryRaw<{ enabled: boolean; transfer: boolean }[]>`
    SELECT enabled, transfer FROM photo_demo.account WHERE owner=${owner} FOR UPDATE`
  const [row] = await tx.$queryRaw<Item[]>`
    SELECT * FROM photo_demo.item WHERE owner=${owner} AND id=${item} FOR UPDATE`
  return { account, row }
}

function selectPhotos(row: Item, ids: string[]): Copy[] {
  const manifest = z.array(copy).max(2).parse(row.copies)
  check(ids.length > 0 && ids.length <= 2 && new Set(ids).size === ids.length)
  return ids.map((id) => copy.parse(manifest.find((photo) => photo.id === id)))
}

export function current(row: Item | undefined, action: Action): boolean {
  if (!row || row.revision !== action.revision || row.generation !== action.generation) return false
  try {
    return same(
      action.photos,
      selectPhotos(
        row,
        action.photos.map((p) => p.id)
      )
    )
  } catch {
    return false
  }
}

export async function policy(
  tx: Tx,
  registry: AiModelRegistry,
  slug: string
): Promise<AiExecutionDescriptor> {
  const model = await registry.resolveModelInTransaction(tx, slug)
  check(model && registry.hasCredential(model) && model.provider.type === 'ANTHROPIC')
  check(
    model.providerModelName === 'claude-opus-4-8' &&
      model.provider.dataRetentionClass === 'provider_default'
  )
  check(model.capabilities.vision && model.capabilities.structured_output)
  check(model.contextLimit && model.contextLimit >= 4096 && model.maxOutputTokens)
  return freezeAiModel(model)
}

// owner comes from authorization. The model slug belongs to server configuration.
export function requestAnalysis(
  db: PrismaService,
  registry: AiModelRegistry,
  slug: string,
  input: { owner: string; item: string; request: string; previous: number; ids: string[] }
): Promise<string> {
  const { owner, item, request, previous, ids } = input
  return db.$transaction(async (tx) => {
    const { account, row } = await lock(tx, name.parse(owner), name.parse(item))
    check(account?.enabled && row)
    const [existing] = await tx.$queryRaw<Action[]>`SELECT * FROM photo_demo.analysis
      WHERE owner=${owner} AND request=${name.parse(request)}`
    if (existing) {
      check(
        existing.item === item &&
          existing.generation === previous + 1 &&
          same(
            existing.photos.map((p) => p.id),
            ids
          )
      )
      return existing.id
    }
    check(account.transfer && row.generation === previous)
    const [active] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM photo_demo.analysis
      WHERE item=${item} AND state IN ('queued','sent','unknown') FOR UPDATE`
    check(!active)
    const photos = selectPhotos(row, ids)
    const execution = await policy(tx, registry, slug)
    const id = randomUUID()
    await tx.$executeRaw`UPDATE photo_demo.item SET generation=generation+1 WHERE id=${item}`
    await tx.$executeRaw`INSERT INTO photo_demo.analysis
      (id,owner,item,request,generation,revision,photos,execution)
      VALUES (${id},${owner},${item},${request},${previous + 1},${row.revision},
        ${JSON.stringify(photos)}::jsonb,${JSON.stringify(execution)}::jsonb)`
    return id
  })
}

export async function lockedAction(
  tx: Tx,
  owner: string,
  item: string,
  id: string
): Promise<Scope & { action: Action }> {
  const scope = await lock(tx, owner, item)
  const [action] = await tx.$queryRaw<Action[]>`SELECT * FROM photo_demo.analysis
    WHERE owner=${owner} AND item=${item} AND id=${id} FOR UPDATE`
  check(action)
  return { ...scope, action }
}

// Return only a safe projection. Confirming a corrected value is an explicit user command.
export function review(
  db: PrismaService,
  owner: string,
  item: string,
  id: string,
  command?: 'cancel' | { key: string; year: number; revision: number; generation: number }
): Promise<{ state: string; year?: number | null; revision?: number; generation?: number }> {
  return db.$transaction(async (tx) => {
    const { account, row, action } = await lockedAction(tx, owner, item, id)
    check(account?.enabled && row)
    if (command === 'cancel') {
      check(action.state !== 'confirmed')
      await tx.$executeRaw`UPDATE photo_demo.analysis SET cancelled=true, suggestion=NULL,
        state=CASE WHEN state IN ('queued','draft') THEN 'cancelled' ELSE state END WHERE id=${id}`
      return { state: 'cancel_requested' }
    }
    const valid = current(row, action)
    if (!command) {
      if (action.state !== 'draft') return { state: action.state }
      return valid
        ? {
            state: 'draft',
            year: action.suggestion,
            revision: action.revision,
            generation: action.generation,
          }
        : { state: 'stale' }
    }
    const { key, year, revision, generation } = command
    check(action.revision === revision && action.generation === generation)
    if (action.confirmation) {
      check(action.confirmation === key && action.chosen === year)
      return { state: 'confirmed' }
    }
    check(valid && action.state === 'draft' && !action.cancelled)
    await tx.$executeRaw`UPDATE photo_demo.item SET year=${z.int().min(1).max(9999).parse(year)},
      revision=revision+1 WHERE id=${item}`
    await tx.$executeRaw`UPDATE photo_demo.analysis SET state='confirmed',
      confirmation=${name.parse(key)}, chosen=${year} WHERE id=${id}`
    return { state: 'confirmed' }
  })
}
