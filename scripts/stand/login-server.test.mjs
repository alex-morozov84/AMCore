import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loginHandler } from './login-server.mjs'
import { issuer, prepareLogin } from './login-source.mjs'
import { previewSites } from './preview-addresses.mjs'
import { cp, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const address = '192.168.10.11'
const product = 'https://app-test.local:3000'
const consoleOrigin = 'https://console-test.local:3000'
const stand = {
  purpose: 'preview',
  fixtureProfile: 'default',
  ports: { login: 3002 },
  origins: { product, console: consoleOrigin },
  sourceSettings: { locales: { enabled: ['en', 'ru'] } },
  consoleEnabled: true,
  consoleTopology: 'path',
  consoleSlug: 'office',
  localePrefix: '/en',
}

test('mobile requests must match the local socket before reading a link', async () => {
  let reads = 0
  const serve = loginHandler({
    ...stand,
    mobileNames: 'flat',
    mobilePreview: { address },
    get id() {
      reads++
      throw new Error('stop at link read')
    },
  })
  const headers = {
    host: new URL(product).host,
    origin: product,
    'content-length': '43',
    'x-forwarded-for': address,
    'x-real-ip': address,
  }
  const socket = {
    localAddress: address,
    remoteAddress: address,
    encrypted: true,
    servername: new URL(product).hostname,
  }
  async function attempt(change) {
    const req = {
      method: 'POST',
      url: '/stand-grant',
      socket,
      headers,
      async *[Symbol.asyncIterator]() {
        yield 'x'.repeat(43)
      },
      ...change,
    }
    const res = {
      setHeader(key, value) {
        assert.equal(key, 'Cache-Control')
        assert.equal(value, 'no-store')
      },
      writeHead(status) {
        assert.equal(status, 403)
        return this
      },
      end() {},
    }
    await serve(req, res)
  }
  for (const method of ['GET', 'HEAD', 'OPTIONS']) await attempt({ method })
  await attempt({ socket: { ...socket, remoteAddress: '192.168.10.12' } })
  await attempt({ socket: { ...socket, localAddress: '127.0.0.1' } })
  await attempt({ socket: { ...socket, servername: 'other.local' } })
  await attempt({ headers: { ...headers, origin: 'https://other.local' } })
  await attempt({ headers: { ...headers, host: 'other.local' } })
  await attempt({ url: '/stand-grant?next=/users' })
  assert.equal(reads, 0)
  await attempt({})
  assert.equal(reads, 1)
})

test('only actual desktop sites acquire a CSP entry, with a matching physical route', async (t) => {
  const snapshot = await mkdtemp(join(tmpdir(), 'login-preview-'))
  t.after(() => rm(snapshot, { recursive: true, force: true }))
  const src = join(snapshot, 'apps/web/src')
  for (const folder of ['app/[locale]/office', '_app', 'shared/lib/csp'])
    await mkdir(join(src, folder), { recursive: true })
  await cp(
    join(import.meta.dirname, '../../docker/testing/stand-login'),
    join(snapshot, 'docker/testing/stand-login'),
    { recursive: true }
  )
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')
  t.after(() => Object.defineProperty(process, 'platform', platform))
  Object.defineProperty(process, 'platform', { value: 'linux' })
  const m = { ...stand, snapshot, topology: 'host' }
  for (const changes of [{}, { ports: {}, topology: 'path' }]) {
    const saved = { ...m, ...changes, images: ['retained'] }
    for (let run = 0; run < 2; run++) {
      await prepareLogin(saved, true)
      assert.equal(saved.login, false)
      assert.deepEqual(saved.images, ['retained'])
    }
  }
  assert.equal(issuer(m, 'http://app.localhost:3000'), 'http://app.localhost:3002')
  Object.defineProperty(process, 'platform', { value: 'darwin' })
  assert.deepEqual(previewSites(m), ['product'])
  assert.deepEqual(previewSites({ ...m, consoleEnabled: false, consoleTopology: 'host' }), [
    'product',
  ])
  for (const changes of [
    { purpose: 'e2e' },
    { productStand: { snapshotOnly: true } },
    { mocked: true },
    { fixtureProfile: 'account-mfa-ui' },
  ]) {
    const excluded = { ...m, ...changes }
    await prepareLogin(excluded, true)
    assert.equal(excluded.login, false)
  }
  m.consoleTopology = 'host'
  await prepareLogin(m, true)
  const map = JSON.parse(
    await readFile(join(src, 'shared/lib/csp/development-connections.json'), 'utf8')
  )
  assert.deepEqual(
    Object.keys(map).sort(),
    [
      product + '/en/stand-login',
      product + '/ru/stand-login',
      consoleOrigin + '/en/office/stand-login',
      consoleOrigin + '/ru/office/stand-login',
    ].sort()
  )
  assert.equal(map[product + '/ru/stand-login'], 'https://app-test.local:3002')
  assert.equal(issuer({ ...m, mobileNames: 'flat' }, product), product)
  assert.match(
    await readFile(join(src, 'app/[locale]/office/stand-login/page.tsx'), 'utf8'),
    /requireConsoleEnabled\(\)/
  )
  await assert.rejects(prepareLogin(m, true), { code: 'EEXIST' })
})
