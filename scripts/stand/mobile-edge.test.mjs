import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer, request } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createSecureContext } from 'node:tls'
import { createMobileEdge } from './mobile-preview.mjs'
import { ensurePreviewAuthority, issuePreviewCertificate } from './preview-ca.mjs'
import { mobilePortalPaths } from './mobile-portal-paths.mjs'

test('one TLS listener pins the web site to SNI and Host and preserves separate secure cookies', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'amcore-edge-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const authority = await ensurePreviewAuthority(join(dir, 'ca'))
  const root = await readFile(authority.root)
  const sites = new Map()
  const settings = {
    locales: { enabled: ['en', 'ru'] },
    'admin-console': { mode: 'host', alias: 'ops' },
    'product-admin': { mode: 'host', alias: 'users' },
  }
  for (const key of ['product', 'staff', 'console']) {
    const url = new URL(`https://${key}.local:8443`)
    const pair = await issuePreviewCertificate(authority, url.hostname, url.hostname)
    sites.set(url.hostname, {
      url,
      context: createSecureContext(pair),
      allowed: mobilePortalPaths(settings, key),
    })
  }
  const received = []
  const upstream = createServer(
    {
      SNICallback(name, done) {
        done(null, sites.get(name)?.context)
      },
    },
    (req, res) => {
      received.push({
        name: req.socket.servername,
        host: req.headers.host,
        ip: req.headers['x-real-ip'],
        requestId: req.headers['x-nextjs-request-id'],
        htmlId: req.headers['x-nextjs-html-request-id'],
        rewrite: req.headers['x-nextjs-rewrite'],
      })
      res.setHeader('Set-Cookie', [
        'a=1; HttpOnly; Path=/; SameSite=Strict',
        'b=; Max-Age=0; Secure',
      ])
      res.writeHead(204).end()
    }
  )
  t.after(() => upstream.close())
  await once(upstream.listen(0, '127.0.0.1'), 'listening')
  const { edge, sockets } = createMobileEdge(
    sites,
    sites.get('product.local').url,
    new URL('https://api.local:8443'),
    { root, port: upstream.address().port }
  )
  t.after(() => {
    edge.close()
    for (const socket of sockets) socket.destroy()
  })
  await once(edge.listen(0, '127.0.0.1'), 'listening')
  const call = (name, path, host = name + ':8443', origin) =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          hostname: '127.0.0.1',
          port: edge.address().port,
          ca: root,
          agent: false,
          servername: name,
          path,
          method: origin ? 'POST' : 'GET',
          headers: {
            host,
            'x-nextjs-request-id': 'a4',
            'x-nextjs-html-request-id': 'c5',
            'x-nextjs-rewrite': 'deny',
            'x-real-ip': '192.0.2.1',
            ...(origin && { origin }),
          },
        },
        (res) => {
          res.resume()
          resolve(res)
        }
      )
      req.on('error', reject)
      req.end()
    })
  for (const [name, path] of [
    ['staff.local', '/api/product-admin/auth/login'],
    ['console.local', '/api/access'],
    ['console.local', '/ru/users'],
    ['product.local', '/ru/login'],
  ]) {
    const res = await call(name, path)
    assert.equal(res.statusCode, 204)
    assert.deepEqual(received.pop(), {
      name,
      host: name + ':8443',
      ip: undefined,
      requestId: 'a4',
      htmlId: 'c5',
      rewrite: undefined,
    })
    assert.deepEqual(res.headers['set-cookie'], [
      'a=1; HttpOnly; Path=/; SameSite=Strict; Secure',
      'b=; Max-Age=0; Secure',
    ])
  }
  await assert.rejects(call('api.local', '/'))
  await assert.rejects(call('', '/', 'product.local:8443'))
  assert.equal((await call('staff.local', '/', 'product.local:8443')).statusCode, 421)
  assert.equal((await call('staff.local', '/', 'staff.local:8444')).statusCode, 421)
  assert.equal((await call('staff.local', '/api/v1/storage/public')).statusCode, 404)
  assert.equal((await call('staff.local', '/api/console/access')).statusCode, 404)
  assert.equal(
    (await call('console.local', '/api/access', undefined, 'https://staff.local:8443')).statusCode,
    404
  )
  assert.equal(received.length, 0)
})
