import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer as createHttpServer, request } from 'node:http'
import { createServer as createHttpsServer } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { mobilePortalPaths } from './mobile-portal-paths.mjs'
import { relayRequest } from './mobile-preview.mjs'

test('mobile relay sends only exact public storage reads to the API without credentials', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'amcore-mobile-relay-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const keyFile = join(dir, 'key.pem')
  const certFile = join(dir, 'cert.pem')
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-nodes',
      '-newkey',
      'rsa:2048',
      '-days',
      '1',
      '-keyout',
      keyFile,
      '-out',
      certFile,
      '-subj',
      '/CN=portal.local',
      '-addext',
      'subjectAltName=DNS:portal.local,DNS:api.local',
    ],
    { stdio: 'pipe' }
  )
  const root = await readFile(certFile)
  const received = []
  const upstream = createHttpsServer({ key: await readFile(keyFile), cert: root }, (req, res) => {
    received.push({
      method: req.method,
      path: req.url,
      sni: req.socket.servername,
      host: req.headers.host,
      cookie: req.headers.cookie,
      authorization: req.headers.authorization,
    })
    res.writeHead(204).end()
  })
  t.after(() => upstream.close())
  await once(upstream.listen(0, '127.0.0.1'), 'listening')
  const portal = new URL('https://portal.local:8443')
  const api = new URL('https://api.local:8443')
  const allowed = mobilePortalPaths({
    locales: { enabled: ['en', 'ru'] },
    'admin-console': { alias: 'operations' },
    'product-admin': { alias: 'staff-panel' },
  })
  const target = { port: upstream.address().port, root }
  const listener = createHttpServer((req, res) =>
    relayRequest(portal, api, target, allowed, req, res)
  )
  t.after(() => listener.close())
  await once(listener.listen(0, '127.0.0.1'), 'listening')

  const cookie = 'fixture=yes'
  const authorization = 'Bearer <fixture>'
  const publicPath = '/api/v1/storage/public'
  const query = '?key=public%2Favatar.webp'
  const call = (path, method, host = portal.host) =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          hostname: '127.0.0.1',
          port: listener.address().port,
          path,
          method,
          headers: { host, cookie, authorization },
        },
        (res) => {
          res.resume()
          res.once('end', () => resolve(res.statusCode))
        }
      )
      req.once('error', reject)
      req.end()
    })
  for (const method of ['GET', 'HEAD']) {
    assert.equal(await call(publicPath + query, method), 204)
    assert.deepEqual(received.pop(), {
      method,
      path: publicPath + query,
      sni: api.hostname,
      host: api.host,
      cookie: undefined,
      authorization: undefined,
    })
  }

  for (const [method, path] of [
    ['POST', publicPath + query],
    ['GET', publicPath + '/' + query],
    ['GET', publicPath + '/child' + query],
    ['GET', '/api/v1/storage/private' + query],
    ['POST', '/api/auth/login'],
    ['POST', '/api/auth/me/avatar'],
  ]) {
    assert.equal(await call(path, method), 204)
    assert.deepEqual(received.pop(), {
      method,
      path,
      sni: portal.hostname,
      host: portal.host,
      cookie,
      authorization,
    })
  }
  assert.equal(await call(publicPath + query, 'GET', api.host), 421)
  assert.equal(await call('/api/operations/access', 'GET'), 404)
  assert.deepEqual(received, [])
})
