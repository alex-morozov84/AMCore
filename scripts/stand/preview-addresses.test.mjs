import assert from 'node:assert/strict'
import { test } from 'node:test'
import { standHostnames } from './hostnames.mjs'
import { mobilePortalPaths } from './mobile-portal-paths.mjs'
import { previewAddresses, previewOrigins } from './preview-addresses.mjs'

function stand(staff, operations, localePrefix = '/ru') {
  const m = {
    worktree: '/project',
    id: 'preview',
    mobileNames: 'flat',
    ports: { tls: 8443 },
    panelAliases: { staff: 'team_space', console: 'ops' },
    productAdminHost: staff === 'host',
    consoleTopology: operations === 'host' ? 'host' : 'path',
    consoleEnabled: operations !== 'disabled',
    localePrefix,
    exercisedSettings: {
      locales: { enabled: localePrefix ? ['en', 'ru'] : ['ru'] },
      'admin-console': { mode: operations, alias: 'ops' },
      'product-admin': { mode: staff, alias: 'team_space' },
    },
  }
  m.origins = Object.fromEntries(
    Object.entries(standHostnames(m)).map(([k, v]) => [k, `https://${v}:8443`])
  )
  return m
}

for (const staff of ['path', 'host'])
  for (const operations of ['path', 'host', 'disabled']) {
    test(`preview destinations and panel isolation for ${staff}/${operations}`, () => {
      for (const prefix of ['', '/ru']) {
        const m = stand(staff, operations, prefix)
        const urls = previewAddresses(m)
        const portal = m.origins.product + prefix
        assert.equal(urls.product, portal)
        assert.equal(
          urls.staff,
          staff === 'host' ? m.origins.staff + prefix : portal + '/team_space'
        )
        if (operations === 'disabled') assert.ok(!('console' in urls))
        else
          assert.equal(
            urls.console,
            operations === 'host' ? m.origins.console + prefix : portal + '/ops'
          )
        const expected = [...new Set(Object.values(urls).map((value) => new URL(value).origin))]
        assert.deepEqual(
          previewOrigins(m).map((url) => url.origin),
          expected
        )
        assert.ok(!expected.includes(m.origins.api))
        for (const site of ['product', 'staff', 'console']) {
          const allows = mobilePortalPaths(m.exercisedSettings, site)
          assert.equal(allows(prefix + '/team_space/login'), site === 'product' && staff === 'path')
          assert.equal(allows(prefix + '/ops/users'), site === 'product' && operations === 'path')
          assert.equal(
            allows('/api/console/access'),
            operations !== 'disabled' && site === (operations === 'host' ? 'console' : 'product')
          )
          assert.equal(
            allows('/api/product-admin/auth/login'),
            site === (staff === 'host' ? 'staff' : 'product')
          )
          for (const target of [
            '/admin',
            '/manage',
            '/_next/webpack-hmr',
            '/__nextjs_launch-editor',
            '/ru/../ops',
            '/%252fops',
            '/ru//ops',
          ])
            assert.equal(allows(target), false, target)
        }
      }
    })
  }
test('reject an unowned preview name, protocol or port before publication', () => {
  for (const invalid of [
    'https://other.local:8443',
    'http://other.local:8443',
    'https://other.local:443',
  ]) {
    const m = stand('host', 'host')
    m.origins.staff = invalid
    assert.throws(() => previewOrigins(m), /Invalid preview origin/)
  }
})
