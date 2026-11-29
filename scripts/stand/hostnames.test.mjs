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
