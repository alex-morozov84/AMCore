import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { standHostnames } from './hostnames.mjs'

test('mobile names survive replacement and separate parallel tasks and web surfaces', () => {
  const preview = {
    uuid: randomUUID(),
    id: 'first-preview',
    worktree: '/project',
    productAdminHost: true,
    mobileNames: true,
  }
  const names = standHostnames(preview)

  assert.deepEqual(standHostnames({ ...preview, uuid: randomUUID() }), names)
  assert.notEqual(standHostnames({ ...preview, id: 'second-preview' }).product, names.product)
  assert.notEqual(standHostnames({ ...preview, worktree: '/fork' }).product, names.product)
  assert.equal(new Set(Object.values(names)).size, 4)
  assert.match(names.product, /^app-[a-f0-9]{16}\.local$/)
})

test('ordinary stand hostnames retain their existing UUID-based format', () => {
  const uuid = '12345678-abcd-4000-8000-000000000001'
  assert.deepEqual(standHostnames({ uuid }), {
    product: 'app-12345678abcd.localhost',
    console: 'console-12345678abcd.localhost',
    api: 'api-12345678abcd.localhost',
  })
})

test('new stand names follow aliases in both Console host topologies', () => {
  const options = {
    uuid: '12345678-abcd-4000-8000-000000000001',
    worktree: '/product',
    id: 'review',
    panelAliases: { staff: 'admin', console: 'ops_team' },
    consoleEnabled: true,
    consoleTopology: 'host',
  }
  assert.equal(standHostnames(options).console, 'ops-team-12345678abcd.localhost')
  const both = standHostnames({ ...options, productAdminHost: true })
  assert.equal(both.console, 'ops-team.app-12345678abcd.localhost')
  assert.equal(both.staff, 'admin.app-12345678abcd.localhost')
  const mobile = { ...options, mobileNames: true }
  assert.match(standHostnames(mobile).console, /^ops-team-[a-f0-9]{16}\.local$/)
  assert.match(
    standHostnames({ ...mobile, productAdminHost: true }).console,
    /^ops-team\.app-[a-f0-9]{16}\.local$/
  )
  assert.throws(
    () =>
      standHostnames({
        ...options,
        productAdminHost: true,
        panelAliases: { staff: 'ops-team', console: 'ops_team' },
      }),
    /Conflicting managed hostname/
  )
})

test('rejects an alias only when its generated panel HTTPS address is invalid', () => {
  const options = {
    uuid: '12345678-abcd-4000-8000-000000000001',
    panelAliases: { staff: 'xn__a', console: 'xn__a' },
    consoleEnabled: true,
    consoleTopology: 'path',
  }
  assert.doesNotThrow(() => standHostnames(options))
  assert.throws(
    () => standHostnames({ ...options, productAdminHost: true }),
    /alias "xn__a".*invalid HTTPS address/
  )
  assert.throws(
    () => standHostnames({ ...options, consoleTopology: 'host' }),
    /alias "xn__a".*invalid HTTPS address/
  )
})

test('flat Wi-Fi names reserve portal and API labels and retain old stand addresses', () => {
  const options = {
    id: 'phone',
    worktree: '/product',
    mobileNames: 'flat',
    productAdminHost: true,
    consoleEnabled: true,
    consoleTopology: 'host',
    panelAliases: { staff: 'team_space', console: 'ops' },
  }
  const names = standHostnames(options)
  const suffix = names.product.slice(4)
  assert.equal(names.staff, 'team-space-' + suffix)
  assert.equal(names.console, 'ops-' + suffix)
  assert.equal(names.api, 'api-' + suffix)
  const old = standHostnames({ ...options, mobileNames: true })
  assert.equal(old.product, names.product)
  assert.equal(old.staff, 'team-space.' + names.product)
  assert.equal(old.console, 'ops.' + names.product)
  for (const staff of ['api', 'app', 'ops'])
    assert.throws(
      () => standHostnames({ ...options, panelAliases: { ...options.panelAliases, staff } }),
      /Conflicting managed hostname/
    )
})
