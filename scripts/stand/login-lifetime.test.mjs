import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { digest, secret } from './login-link.mjs'

const origin = 'http://example.localhost:3010'
const m = { origins: { product: origin }, ports: { login: 3015 } }

async function submit(handler, token) {
  const request = {
    socket: { remoteAddress: '127.0.0.1', localAddress: '127.0.0.1' },
    headers: { origin, host: 'example.localhost:3015', 'content-length': '43' },
    method: 'POST',
    url: '/stand-grant',
    async *[Symbol.asyncIterator]() {
      yield token
    },
  }
  let status = 200
  let response
  await handler(request, {
    setHeader() {},
    writeHead(code) {
      status = code
      return this
    },
    end(body) {
      if (body) response = JSON.parse(body)
    },
  })
  return { status, next: response?.next }
}

test('link lifetime follows the current Watch and is rechecked after waiting', async (t) => {
  const generationId = 'running'
  const state = { generationId, step: 0 }
  const modules = {
    './login-link.mjs': `
      export { digest, secret, check } from '${new URL('./login-link.mjs', import.meta.url)}'
      export const generation = () => globalThis.previewTest.generationId
      export const readLink = () => globalThis.previewTest.link
    `,
    './invocation.mjs': `
      export function admitInvocation() {}
      export function endInvocation() {}
      export const invocationSql = () => String(globalThis.previewTest.step)
    `,
    './operator-totp.mjs': `
      export const loadFactor = () => ({})
      export const totp = () => ({ secondsLeft: 20 })
    `,
    'node:timers/promises': 'export const setTimeout = () => globalThis.previewTest.advance()',
  }
  globalThis.previewTest = state
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (context.parentURL?.endsWith('/login-server.mjs?lifetime') && Object.hasOwn(modules, name))
        return {
          shortCircuit: true,
          url: 'data:text/javascript,' + encodeURIComponent(modules[name]),
        }
      return next(name, context)
    },
  })
  t.after(() => {
    hooks.deregister()
    delete globalThis.previewTest
  })
  const { loginHandler } = await import('./login-server.mjs?lifetime')
  const handler = loginHandler(m)
  const day = 86400000
  t.mock.timers.enable({ apis: ['Date'], now: day })
  function issue() {
    const token = secret()
    state.link = {
      info: { origin, area: 'console', role: 'SUPER_ADMIN' },
      hash: digest(token),
      generationId,
      expires: Date.now() + day,
    }
    return token
  }

  const overnight = issue()
  t.mock.timers.tick(day / 2)
  const attempts = await Promise.all([submit(handler, overnight), submit(handler, overnight)])
  assert.deepEqual(attempts.map((a) => a.status).sort(), [200, 403])
  assert.equal((await submit(handler, overnight)).status, 403)

  const expired = issue()
  t.mock.timers.tick(day)
  assert.equal((await submit(handler, expired)).status, 403)
  const stopped = issue()
  state.generationId = 'restarted'
  assert.equal((await submit(loginHandler(m), stopped)).status, 403)
  state.generationId = generationId

  for (const [change, expected] of [
    [issue, 403],
    [() => t.mock.timers.tick(90000), 403],
    [() => {}, 200],
  ]) {
    const { next } = await submit(handler, issue())
    assert.ok(next)
    state.step = Math.floor(Date.now() / 30000)
    state.advance = () => {
      t.mock.timers.tick(30000)
      change()
    }
    const result = await submit(handler, next)
    assert.equal(result.status, expected)
    assert.equal((await submit(handler, next)).status, 403)
  }
})
