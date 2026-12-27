import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import { jest } from '@jest/globals'
import sharp from 'sharp'

import { type Action, requestAnalysis, review } from '../recipes/ai/photo-commands'
import { expire, PhotoWorker, settle, type Target } from '../recipes/ai/photo-worker'
import { AI_PROVIDER_ADAPTERS } from '../src/infrastructure/ai/gateway/ai-gateway.types'
import { AiCredentialResolver } from '../src/infrastructure/ai/gateway/credential-resolver'
import { ModelGateway } from '../src/infrastructure/ai/gateway/model-gateway.service'
import { AnthropicAdapter } from '../src/infrastructure/ai/gateway/providers/anthropic.adapter'
import { AiModelRegistry } from '../src/infrastructure/ai/registry/ai-model-registry.service'
import { AiUsageLedgerService } from '../src/infrastructure/ai/usage/ai-usage-ledger.service'
import { StorageService } from '../src/infrastructure/storage'

import { resetConsistencyData, stopConsistencyWake } from './fixtures/ai-consistency-context'
import { selectSdkModel } from './fixtures/ai-sdk-consistency'
import { gate } from './fixtures/ai-structured-output'
import { type E2ETestContext, setupE2ETest, teardownE2ETest } from './helpers'

describe('Private photos to a reviewed field (real gateway, isolated storage and PG)', () => {
  let context: E2ETestContext
  let db: E2ETestContext['prisma']
  let storage: StorageService
  let registry: AiModelRegistry
  let ledger: AiUsageLedgerService
  let gateway: ModelGateway
  let content: string
  let finish: string
  let status: number
  let inFlight: () => Promise<void>
  const requests: Record<string, unknown>[] = []
  const signal = new AbortController().signal
  const owner = 'owner'
  const item = 'a'
  const ids = ['a1', 'a2']
  const usage = { inputTokens: 10, outputTokens: 5, totalTokens: 15 }
  const transport: typeof fetch = async (url, init) => {
    requests.push({ ...JSON.parse(String(init?.body)), endpoint: String(url) })
    await inFlight()
    if (status !== 200)
      return Response.json(
        { error: { type: 'rate_limit_error', message: 'fixture' } },
        { status, headers: { 'retry-after': '60' } }
      )
    return Response.json({
      id: 'msg_fixture',
      type: 'message',
      role: 'assistant',
      model: 'claude-opus-4-8',
      content: [{ type: 'text', text: content }],
      stop_reason: finish,
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 5 },
    })
  }
  const adapter = new AnthropicAdapter(transport)
  const services = () => ({ db, ledger, registry, storage, gateway })
  const run = (target: Target) => new PhotoWorker(services()).run(target, signal)
  const row = async ({ id }: Target) =>
    (await db.$queryRaw<Action[]>`SELECT * FROM photo_demo.analysis WHERE id=${id}`)[0]!
  const start = async (request = 'request', previous = 0, photos = ids, object = item) => ({
    owner,
    item: object,
    id: await requestAnalysis(db, registry, 'fixture-model', {
      owner,
      item: object,
      request,
      previous,
      ids: photos,
    }),
  })
  const command = { key: 'choose', year: 2020, revision: 0, generation: 1 }
  const bytes: Buffer[] = []
  async function seedPhoto(id: string, index: number) {
    const body = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: index, g: 0, b: 0 } },
    })
      .png()
      .toBuffer()
    bytes[index] = body
    const digest = createHash('sha256').update(body).digest('hex')
    await storage.upload({ key: `photo-demo/${id}/${digest}.png`, body, visibility: 'private' })
    return { id, digest, bytes: body.length, width: 16, height: 16 }
  }
  beforeAll(async () => {
    context = await setupE2ETest((builder) =>
      builder.overrideProvider(AI_PROVIDER_ADAPTERS).useValue([adapter])
    )
    await stopConsistencyWake(context)
    db = context.prisma
    storage = context.app.get(StorageService)
    registry = context.app.get(AiModelRegistry)
    ledger = context.app.get(AiUsageLedgerService)
    gateway = context.app.get(ModelGateway)
    await resetConsistencyData(context)
    const sql = await readFile(
      resolve(import.meta.dirname, '../recipes/ai/photo-analysis.sql'),
      'utf8'
    )
    for (const statement of sql.split(';').filter((part) => part.trim()))
      await db.$executeRawUnsafe(statement)
  }, 180000)
  afterAll(async () => teardownE2ETest(context), 120000)
  beforeEach(async () => {
    requests.length = 0
    content = '{"year":null}'
    finish = 'end_turn'
    status = 200
    inFlight = async () => undefined
    await db.aiUsageLedger.deleteMany()
    await db.aiModel.deleteMany({ where: { slug: 'fixture-model' } })
    await db.aiProvider.deleteMany({ where: { slug: 'fixture-provider' } })
    const { model } = await selectSdkModel(context, 'ANTHROPIC')
    await db.aiModel.update({
      where: { id: model.id },
      data: {
        capabilities: { vision: true, structured_output: true, text: true },
        providerModelName: 'claude-opus-4-8',
      },
    })
    await registry.invalidate()
    await db.$executeRaw`TRUNCATE photo_demo.analysis,photo_demo.item,photo_demo.account`
    await db.$executeRaw`INSERT INTO photo_demo.account(owner,transfer,daily) VALUES ('owner',true,3),('other',true,3)`
    const [a1, a2, b2, c] = await Promise.all(['a1', 'a2', 'b2', 'c'].map(seedPhoto))
    await db.$executeRaw`INSERT INTO photo_demo.item(id,owner,copies) VALUES
      ('a','owner',${JSON.stringify([a1, a2])}::jsonb), ('b','owner',${JSON.stringify([b2])}::jsonb),
      ('c','other',${JSON.stringify([c])}::jsonb)`
  })
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('sends two ordered PNGs once, accepts unknown, and preserves a correction across a new analysis', async () => {
    const target = await start()
    await run(target)
    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({
      endpoint: 'https://api.anthropic.com/v1/messages',
      max_tokens: 96,
      output_config: {
        format: {
          type: 'json_schema',
          schema: { required: ['year'], additionalProperties: false },
        },
      },
      messages: [
        {
          role: 'user',
          content: bytes.slice(0, 2).map((data) => ({
            type: 'image',
            source: { type: 'base64', data: data.toString('base64') },
          })),
        },
      ],
    })
    expect(requests[0]).not.toHaveProperty('tools')
    expect(await review(db, owner, item, target.id)).toMatchObject({ state: 'draft', year: null })
    await review(db, owner, item, target.id, command)
    await expect(review(db, owner, item, target.id, command)).resolves.toEqual({
      state: 'confirmed',
    })
    await expect(
      review(db, owner, item, target.id, { ...command, key: 'second' })
    ).rejects.toThrow()
    expect(await start()).toEqual(target)
    await expect(start('request', 0, [...ids].reverse())).rejects.toThrow()
    content = '{"year":2021}'
    const next = await start('again', 1, ['a1'])
    await run(next)
    expect(requests[1]).toMatchObject({ messages: [{ content: [{ type: 'image' }] }] })
    expect(await review(db, owner, item, next.id)).toMatchObject({ state: 'draft', year: 2021 })
    expect(await db.$queryRaw`SELECT year FROM photo_demo.item WHERE id='a'`).toEqual([
      { year: 2020 },
    ])
    expect(await db.aiUsageLedger.count()).toBe(2)
    expect(await db.aiRun.count()).toBe(0)
  })

  it('rejects mixed items or foreign ownership, including the second photo, before any read', async () => {
    const read = jest.spyOn(storage, 'downloadStream')
    for (const id of ['b2', 'c', 'missing', 'a1'])
      await expect(start('request', 0, ['a1', id])).rejects.toThrow()
    await expect(start('request', 0, ['c'], 'c')).rejects.toThrow()
    expect(read).not.toHaveBeenCalled()
    expect(requests).toHaveLength(0)
  })

  it('serializes competing keys, duplicate workers and redelivery after restart', async () => {
    const results = await Promise.allSettled([start(), start('other')])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const target = await start(results[0]!.status === 'fulfilled' ? 'request' : 'other')
    const ready = gate()
    const download = storage.downloadStream.bind(storage)
    let readers = 0
    jest.spyOn(storage, 'downloadStream').mockImplementation(async (key) => {
      if (++readers === 2) ready.release()
      await ready.promise
      return download(key)
    })
    await Promise.allSettled([run(target), run(target)])
    await run(target)
    expect(requests).toHaveLength(1)
    expect(await row(target)).toMatchObject({ state: 'draft' })
    expect(await db.aiUsageLedger.count()).toBe(1)
  })

  it('reserves the final slot once even on different items', async () => {
    await db.$executeRaw`UPDATE photo_demo.account SET daily=1`
    const other = await start('other', 0, ['b2'], 'b')
    await Promise.allSettled([run(await start()), run(other)])
    expect(requests).toHaveLength(1)
  })

  it.each(['{"year":"?"}', '{"year":1,"extra":true}', 'null', '{'])(
    'rejects %s but accounts once',
    async (bad) => {
      content = bad
      const target = await start()
      await run(target)
      const result = await row(target)
      expect(result).toMatchObject({ state: 'rejected', suggestion: null })
      expect(await db.aiUsageLedger.findMany()).toMatchObject([
        { id: result.ledger, ...usageFields() },
      ])
      expect(requests).toHaveLength(1)
    }
  )
  function usageFields() {
    return { userId: owner, runId: null, inputTokens: 10, outputTokens: 5 }
  }

  it.each(['max_tokens', 'refusal'])('rejects a valid object on %s', async (reason) => {
    finish = reason
    const target = await start()
    await run(target)
    expect(await row(target)).toMatchObject({ state: 'rejected', ledger: expect.any(String) })
  })

  it.each(['cancel', 'revoke', 'replace', 'delete', 'edit'])(
    'preserves accounting without publishing on %s',
    async (change) => {
      const target = await start()
      inFlight = async () => {
        if (change === 'cancel') await review(db, owner, item, target.id, 'cancel')
        if (change === 'revoke') await db.$executeRaw`UPDATE photo_demo.account SET enabled=false`
        if (change === 'replace')
          await db.$executeRaw`UPDATE photo_demo.item SET copies='[]',revision=revision+1 WHERE id='a'`
        if (change === 'edit')
          await db.$executeRaw`UPDATE photo_demo.item SET year=2020,revision=revision+1 WHERE id='a'`
        if (change === 'delete') await db.$executeRaw`DELETE FROM photo_demo.item WHERE id='a'`
      }
      await run(target)
      expect(await row(target)).toMatchObject({
        state: change === 'cancel' ? 'cancelled' : 'rejected',
        ledger: expect.any(String),
      })
      await run(target)
      expect(requests).toHaveLength(1)
      const visible = await review(db, owner, item, target.id).catch(() => null)
      expect(visible === null).toBe(change === 'revoke' || change === 'delete')
    }
  )

  it('refuses stale confirmation and hides the draft after access changes', async () => {
    const target = await start()
    await run(target)
    await db.$executeRaw`UPDATE photo_demo.item SET revision=revision+1 WHERE id='a'`
    expect(await review(db, owner, item, target.id)).toEqual({ state: 'stale' })
    await expect(review(db, owner, item, target.id, command)).rejects.toThrow()
    await db.$executeRaw`UPDATE photo_demo.account SET enabled=false`
    await expect(review(db, owner, item, target.id)).rejects.toThrow()
  })

  it.each(['cancel', 'transfer', 'replace', 'deadline'])(
    'checks %s again after reading files',
    async (change) => {
      const target = await start()
      const download = storage.downloadStream.bind(storage)
      jest.spyOn(storage, 'downloadStream').mockImplementationOnce(async (key) => {
        if (change === 'cancel') await review(db, owner, item, target.id, 'cancel')
        if (change === 'transfer')
          await db.$executeRaw`UPDATE photo_demo.account SET transfer=false`
        if (change === 'replace')
          await db.$executeRaw`UPDATE photo_demo.item SET copies='[]' WHERE id='a'`
        if (change === 'deadline')
          await db.$executeRaw`UPDATE photo_demo.analysis SET deadline=clock_timestamp()`
        return download(key)
      })
      await expect(run(target)).rejects.toThrow()
      expect(requests).toHaveLength(0)
    }
  )

  it.each(['vision', 'structured_output', 'credential', 'model', 'version', 'method'])(
    'stops without %s',
    async (missing) => {
      const target = await start()
      if (missing === 'version') await db.$executeRaw`UPDATE photo_demo.analysis SET profile=2`
      else if (missing === 'credential')
        jest.spyOn(AiCredentialResolver.prototype, 'getCredential').mockReturnValue(null)
      else if (missing === 'method') {
        Object.defineProperty(adapter, 'generateObject', { value: undefined, configurable: true })
      } else
        await db.aiModel.update({
          where: { slug: 'fixture-model' },
          data:
            missing === 'model'
              ? { enabled: false }
              : { capabilities: { vision: true, structured_output: true, [missing]: false } },
        })
      try {
        await expect(run(target)).rejects.toThrow()
      } finally {
        if (missing === 'method') Reflect.deleteProperty(adapter, 'generateObject')
      }
      expect(requests).toHaveLength(0)
    }
  )

  it.each([0, 1])(
    'rejects changed or oversized stored bytes before submission (%i)',
    async (extra) => {
      const target = await start()
      const photo = (await row(target)).photos[1]!
      await storage.upload({
        key: `photo-demo/${photo.id}/${photo.digest}.png`,
        body: Buffer.alloc(photo.bytes + extra),
      })
      await expect(run(target)).rejects.toThrow()
      expect(requests).toHaveLength(0)
    }
  )

  it('allows bounded preparation after a lost read, never replays an abandoned admission', async () => {
    const target = await start()
    jest.spyOn(storage, 'downloadStream').mockRejectedValueOnce(new Error('lost read'))
    await expect(run(target)).rejects.toThrow()
    expect(requests).toHaveLength(0)
    const insert = jest.spyOn(ledger, 'recordTx').mockRejectedValue(new Error('offline'))
    await expect(run(target)).rejects.toThrow('offline')
    insert.mockRestore()
    await db.$executeRaw`UPDATE photo_demo.analysis SET deadline=clock_timestamp()`
    await expire(db)
    await run(target)
    expect(await row(target)).toMatchObject({ state: 'unknown', ledger: null })
    await expect(start('another', 1)).rejects.toThrow()
    expect(requests).toHaveLength(1)
    await settle(services(), target, { usage, draft: { year: 1980 } })
    await settle(services(), target, { usage })
    expect(await row(target)).toMatchObject({
      state: 'rejected',
      suggestion: null,
      ledger: expect.any(String),
    })
    expect(await db.aiUsageLedger.count()).toBe(1)
  })

  it('never sends after losing the admission commit acknowledgement', async () => {
    await db.$executeRaw`UPDATE photo_demo.account SET daily=1`
    const target = await start()
    const original = db.$transaction.bind(db)
    const fault = jest.spyOn(db, '$transaction').mockImplementation(async (operation) => {
      const result = await original(operation)
      if ((await row(target)).state === 'sent') throw new Error('lost commit acknowledgement')
      return result
    })
    try {
      await expect(run(target)).rejects.toThrow('analysis_admission_unconfirmed')
    } finally {
      fault.mockRestore()
    }
    expect(await row(target)).toMatchObject({ state: 'sent', ledger: null })
    expect(await start()).toEqual(target)
    await run(target)
    await db.$executeRaw`UPDATE photo_demo.analysis SET deadline=clock_timestamp()`
    await expire(db)
    expect(await row(target)).toMatchObject({ state: 'unknown', ledger: null })
    await expect(start('another', 1)).rejects.toThrow()
    await expect(run(await start('other', 0, ['b2'], 'b'))).rejects.toThrow()
    expect(requests).toHaveLength(0)
  })

  it('rolls back both writes, retries only settlement and tolerates a lost acknowledgement', async () => {
    const target = await start()
    const original = ledger.recordTx.bind(ledger)
    jest.spyOn(ledger, 'recordTx').mockImplementationOnce(async (tx, input) => {
      await original(tx, input)
      throw new Error('transaction lost')
    })
    await run(target)
    const result = await row(target)
    await settle(services(), target, { usage })
    expect(await db.aiUsageLedger.findMany()).toMatchObject([
      { id: result.ledger, ...usageFields() },
    ])
    expect(result.state).toBe('draft')
    expect(requests).toHaveLength(1)
  })

  it.each(['429', 'disconnect'])(
    'keeps ambiguous %s blocked even under a new key',
    async (mode) => {
      const target = await start()
      if (mode === '429') status = 429
      else
        inFlight = async () => {
          throw new Error('connection lost')
        }
      await run(target)
      await run(target)
      expect(await row(target)).toMatchObject({ state: 'unknown', ledger: null })
      await expect(start('different', 1)).rejects.toThrow()
      const [limit] = await db.$queryRaw<
        { blocked: boolean }[]
      >`SELECT resume_at>clock_timestamp() AS blocked FROM photo_demo.account WHERE owner='owner'`
      expect(limit?.blocked).toBe(mode === '429')
      expect(requests).toHaveLength(1)
    }
  )

  it('records usage without publishing when an adapter omits the finish receipt', async () => {
    const generate = adapter.generateObject.bind(adapter)
    jest.spyOn(adapter, 'generateObject').mockImplementationOnce(async (input, schema) => {
      const result = await generate(input, schema)
      delete result.receipt
      return result
    })
    const target = await start()
    await run(target)
    expect(await row(target)).toMatchObject({ state: 'rejected', ledger: expect.any(String) })
    expect(requests).toHaveLength(1)
  })

  it('retains the unresolved reservation beyond the rolling day, even after deleting the item', async () => {
    const target = await start()
    await db.$executeRaw`UPDATE photo_demo.account SET daily=1`
    await db.$executeRaw`UPDATE photo_demo.analysis SET admitted=clock_timestamp()-interval '25 hours', state='sent',deadline=clock_timestamp() WHERE id=${target.id}`
    await db.$executeRaw`DELETE FROM photo_demo.item WHERE id='a'`
    await expire(db)
    const other = await start('other', 0, ['b2'], 'b')
    await expect(run(other)).rejects.toThrow()
    expect(requests).toHaveLength(0)
    expect(await row(target)).toMatchObject({ state: 'unknown' })
  })
})
