import { z } from 'zod'

import { structuredFixture } from '../../../../test/fixtures/ai-structured-output.js'
import { AiProviderType } from '../../../generated/prisma/client.js'

import { AiCredentialResolver } from './credential-resolver.js'
import { ModelGateway } from './model-gateway.service.js'
import { AnthropicAdapter } from './providers/anthropic.adapter.js'
import { OpenAICompatibleAdapter } from './providers/openai-compatible.adapter.js'

const read = jest.fn()
jest.mock('node:fs/promises', () => ({ readFile: (...args: unknown[]) => read(...args) }))

// No host key or external transport. The product stores the version seen before confirmation.
function preview(
  role = 'worker',
  transport?: typeof fetch,
  type: AiProviderType = AiProviderType.OPENAI
) {
  const { call, requests, adapter } = structuredFixture('{"ok":true}')
  call.model.provider.type = type
  const standAiId = jest.fn(async (): Promise<string | null> => 'current')
  const registry = {
    resolveLiveModel: async () => call.model,
    resolveModel: async () => call.model,
    hasCredential: () => false,
    standAiId,
  }
  const gateway = new ModelGateway(
    [
      transport ? new OpenAICompatibleAdapter(transport) : adapter,
      ...(transport ? [new AnthropicAdapter(transport)] : []),
    ],
    registry as never,
    new AiCredentialResolver({ get: jest.fn() } as never),
    { get: (name: string) => (name === 'PROCESS_ROLE' ? role : 60000) } as never,
    { setContext: jest.fn(), warn: jest.fn() } as never,
    { record: jest.fn() } as never,
    { incAiGeneration: jest.fn(), incAiTokens: jest.fn() } as never
  )
  const request = {
    messages: call.messages,
    modelSlug: call.model.slug,
    standAiId: 'current',
    beforeDispatch: jest.fn(async (): Promise<void> => undefined),
  }
  return { gateway, request, requests, standAiId, model: call.model }
}

beforeEach(() => read.mockReset().mockResolvedValue('openai:current\n<fixture-key>'))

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

it.each(['unrelated', 'stale', 'no approval', 'wrong slot', 'web'])(
  'rejects %s before admission',
  async (reason) => {
    const { gateway, request, requests, model } = preview(reason === 'web' ? 'web' : 'worker')
    if (reason === 'wrong slot') model.provider.credentialSlot = null
    await expect(
      gateway.generateText({
        ...request,
        standAiId: reason === 'unrelated' ? undefined : reason === 'stale' ? 'previous' : 'current',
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
    const { gateway, request, requests, standAiId } = preview()
    request.beforeDispatch.mockImplementationOnce(async () => {
      if (change === 'disabled') standAiId.mockResolvedValue(null)
      if (change === 'reenabled') standAiId.mockResolvedValue('next')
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
  const { gateway, request, standAiId, requests } = preview()
  request.beforeDispatch.mockImplementationOnce(async () => {
    request.standAiId = 'next'
    standAiId.mockResolvedValue('next')
    read.mockResolvedValue('next\n<fixture-key>')
  })
  await expect(gateway.generateText(request)).rejects.toMatchObject({
    code: 'model_not_configured',
  })
  expect(requests).toHaveLength(0)
})

it('sends a Claude key only to Anthropic through the same gateway', async () => {
  const transport = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>(async () =>
    Response.json({
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      model: 'claude-opus-4-8',
      content: [{ type: 'text', text: 'ok' }],
      stop_reason: 'end_turn',
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 5 },
    })
  )
  const { gateway, request, standAiId } = preview('worker', transport, AiProviderType.ANTHROPIC)
  read.mockResolvedValue('anthropic:current\n<claude-fixture>')
  await gateway.generateText(request)
  expect(standAiId).toHaveBeenCalledWith(
    expect.objectContaining({
      provider: expect.objectContaining({ type: AiProviderType.ANTHROPIC }),
    })
  )
  expect(transport).toHaveBeenCalledTimes(1)
  const [url, init] = transport.mock.calls[0]!
  expect(new URL(String(url)).origin).toBe('https://api.anthropic.com')
  expect(new Headers(init?.headers).get('x-api-key')).toBe('<claude-fixture>')
  expect(init?.redirect).toBe('error')
})

it('rejects a key for another provider even with the same activation ID', async () => {
  const { gateway, request, requests } = preview()
  read.mockResolvedValue('anthropic:current\n<claude-fixture>')
  await expect(gateway.generateText(request)).rejects.toMatchObject({
    code: 'model_not_configured',
  })
  expect(request.beforeDispatch).not.toHaveBeenCalled()
  expect(requests).toHaveLength(0)
})

it('binds a compatible provider to the exact approved endpoint', async () => {
  const { gateway, model, request, requests } = preview(
    'worker',
    undefined,
    AiProviderType.OPENAI_COMPATIBLE
  )
  read.mockResolvedValue(
    'compatible-28e3d080814ab7fc7b110e81fdac6063c7134e4c648c088e725e8a1079d07e4b:current\n<fixture-key>'
  )
  await gateway.generateObject(request, z.object({ ok: z.boolean() }))
  model.provider.baseUrl = 'https://other.invalid/v1'
  await expect(gateway.generateText(request)).rejects.toMatchObject({
    code: 'model_not_configured',
  })
  expect(requests).toHaveLength(1)
})
