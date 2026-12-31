import { z } from 'zod'

import { structuredFixture } from '../../../../test/fixtures/ai-structured-output.js'
import { AiProviderType } from '../../../generated/prisma/client.js'

import { ModelGateway } from './model-gateway.service.js'
import { OpenAICompatibleAdapter } from './providers/openai-compatible.adapter.js'

const read = jest.fn()
jest.mock('node:fs/promises', () => ({ readFile: (...args: unknown[]) => read(...args) }))

// No host key or external transport. The product stores the version seen before confirmation.
function preview(role = 'worker', transport?: typeof fetch) {
  const { call, requests, adapter } = structuredFixture('{"ok":true}')
  call.model.provider.type = AiProviderType.OPENAI
  const standOpenAiId = jest.fn(async (): Promise<string | null> => 'current')
  const registry = {
    resolveLiveModel: async () => call.model,
    resolveModel: async () => call.model,
    hasCredential: () => false,
    standOpenAiId,
  }
  const gateway = new ModelGateway(
    [transport ? new OpenAICompatibleAdapter(transport) : adapter],
    registry as never,
    { getCredential: jest.fn() } as never,
    { get: (name: string) => (name === 'PROCESS_ROLE' ? role : 60000) } as never,
    { setContext: jest.fn(), warn: jest.fn() } as never,
    { record: jest.fn() } as never,
    { incAiGeneration: jest.fn(), incAiTokens: jest.fn() } as never
  )
  const request = {
    messages: call.messages,
    modelSlug: call.model.slug,
    standOpenAiId: 'current',
    beforeDispatch: jest.fn(async (): Promise<void> => undefined),
  }
  return { gateway, request, requests, standOpenAiId, model: call.model }
}

beforeEach(() => read.mockReset().mockResolvedValue('current\n<fixture-key>'))

it('uses the worker file only on explicit confirmed OPENAI dispatch', async () => {
  const { gateway, request, requests } = preview()
  expect(requests).toHaveLength(0)
  const result = await gateway.generateObject(request, z.object({ ok: z.boolean() }))
  expect(result.object).toEqual({ ok: true })
  expect(request.beforeDispatch).toHaveBeenCalledTimes(1)
  expect(requests).toHaveLength(1)
  expect(new Headers(requests[0]?.headers).get('authorization')).toBe('Bearer <fixture-key>')
  expect(requests[0]?.redirect).toBe('error')
  expect(JSON.stringify(result)).not.toContain('<fixture-key>')
})

it.each(['unrelated', 'stale', 'no approval', 'wrong family', 'wrong slot', 'web'])(
  'rejects %s before admission',
  async (reason) => {
    const { gateway, request, requests, model } = preview(reason === 'web' ? 'web' : 'worker')
    if (reason === 'wrong family') model.provider.type = AiProviderType.OPENAI_COMPATIBLE
    if (reason === 'wrong slot') model.provider.credentialSlot = null
    await expect(
      gateway.generateText({
        ...request,
        standOpenAiId:
          reason === 'unrelated' ? undefined : reason === 'stale' ? 'previous' : 'current',
        beforeDispatch: reason === 'no approval' ? undefined : request.beforeDispatch,
      })
    ).rejects.toMatchObject({ code: 'model_not_configured' })
    expect(request.beforeDispatch).not.toHaveBeenCalled()
    expect(read).not.toHaveBeenCalled()
    expect(requests).toHaveLength(0)
  }
)

it.each(['disabled', 'reenabled', 'missing file', 'wrong file'])(
  'makes no call if %s at the dispatch boundary',
  async (change) => {
    const { gateway, request, requests, standOpenAiId } = preview()
    request.beforeDispatch.mockImplementationOnce(async () => {
      if (change === 'disabled') standOpenAiId.mockResolvedValue(null)
      if (change === 'reenabled') standOpenAiId.mockResolvedValue('next')
      if (change === 'missing file') read.mockRejectedValue(new Error('missing'))
      if (change === 'wrong file') read.mockResolvedValue('previous\n<fixture-key>')
    })
    await expect(gateway.generateText(request)).rejects.toMatchObject({
      code: 'model_not_configured',
    })
    expect(requests).toHaveLength(0)
  }
)

it.each([401, 429, 'timeout'])('does not retry or disclose the key for %s', async (status) => {
  const transport = jest.fn(async () => {
    if (typeof status !== 'number') throw new DOMException('timeout', 'TimeoutError')
    return Response.json({ error: { message: '<fixture-key>' } }, { status })
  })
  const { gateway, request } = preview('worker', transport)
  await expect(gateway.generateText(request)).rejects.not.toThrow('<fixture-key>')
  expect(transport).toHaveBeenCalledTimes(1)
})

it('preserves the product attempt when the worker lost its file before admission', async () => {
  const { gateway, request, requests } = preview()
  read.mockRejectedValueOnce(new Error('missing'))
  await expect(gateway.generateText(request)).rejects.toMatchObject({
    code: 'model_not_configured',
  })
  expect(request.beforeDispatch).not.toHaveBeenCalled()
  expect(requests).toHaveLength(0)
})

it('never adopts a replacement grant during product admission', async () => {
  const { gateway, request, standOpenAiId, requests } = preview()
  request.beforeDispatch.mockImplementationOnce(async () => {
    request.standOpenAiId = 'next'
    standOpenAiId.mockResolvedValue('next')
    read.mockResolvedValue('next\n<fixture-key>')
  })
  await expect(gateway.generateText(request)).rejects.toMatchObject({
    code: 'model_not_configured',
  })
  expect(requests).toHaveLength(0)
})
