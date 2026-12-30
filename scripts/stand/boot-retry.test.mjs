import { test } from 'node:test'
import assert from 'node:assert/strict'
import { requestCancellation, allowCleanup } from './process.mjs'
import { boot } from './boot.mjs'

const bindFailure = () =>
  Object.assign(new Error('compose up failed'), {
    bindingPorts: true,
    stderr: 'Bind for 127.0.0.1:30001 failed',
  })

function stand() {
  return {
    id: 'e2e-retry',
    purpose: 'e2e',
    topology: 'path',
    sourceHash: 'same-hash',
    uuid: 'old-uuid',
    images: { api: 'sha256:old', web: 'sha256:old-web' },
    builds: [{ invocation: 'old', state: 'settled', outcome: 'succeeded' }],
  }
}

test('a preparation failure mentioning a busy port cannot trigger cleanup or retry', async () => {
  const m = stand()
  m.builds = []
  const error = Object.assign(new Error('build failed'), {
    stderr: 'Bind for port is already allocated',
  })
  let starts = 0
  await assert.rejects(
    () =>
      boot(m, true, {
        start: async () => {
          starts++
          throw error
        },
        cleanup: () => assert.fail('unexpected cleanup'),
      }),
    (received) => received === error
  )
  assert.equal(starts, 1)
})

test('late bind failure after the build purges the old identity and rebuilds, transferring nothing', async () => {
  const m = stand()
  const calls = []
  let attempts = 0
  const steps = {
    start: async (current) => {
      calls.push(`start:${current.uuid}`)
      if (++attempts === 1) throw bindFailure()
    },
    cleanup: async (current, purge) => {
      assert.equal(purge, true)
      calls.push(`cleanup:${current.uuid}:images=${Boolean(current.images)}`)
    },
    create: async () => {
      calls.push('create')
      return { id: 'e2e-retry', uuid: 'new-uuid', sourceHash: 'same-hash', purpose: 'e2e' }
    },
  }
  await boot(m, true, steps)
  assert.deepEqual(calls, [
    'start:old-uuid',
    'cleanup:old-uuid:images=true',
    'create',
    'start:new-uuid',
  ])
  assert.equal(m.uuid, 'new-uuid')
  assert.equal(m.images, undefined, 'old image map must not move to the new identity')
  assert.equal(m.builds, undefined, 'old build history stays with the purged identity')
})

test('bind retry keeps the login choice without reusing the old port', async () => {
  for (const login of [true, false]) {
    const m = { ...stand(), purpose: 'preview', login, ports: { login: 31001 } }
    await boot(m, true, {
      start: async (current) => {
        if (current.uuid === 'old-uuid') throw bindFailure()
        assert.equal(current.login, login)
        assert.equal(current.ports, undefined)
      },
      cleanup: async () => {},
      create: async (request) => {
        assert.equal(request.login, login)
        return { uuid: 'new-uuid', sourceHash: 'same-hash', login: request.login }
      },
    })
  }
})

test('mobile bind retry keeps the active owner on the replacement allocation', async () => {
  const mobilePreview = { token: 'current-owner', address: '192.168.1.59', ready: false }
  const options = {
    fixtureProfile: 'product-test',
    productStand: { use: 'preview' },
    settingsPolicy: 'preserve',
    mobileNames: 'flat',
  }
  const m = { ...stand(), ...options, purpose: 'preview', watchExpected: true, mobilePreview }
  let attempts = 0

  await boot(m, true, {
    start: async (current) => {
      if (++attempts === 1) throw bindFailure()
      assert.equal(current.uuid, 'new-uuid')
      assert.equal(current.watchExpected, true)
      assert.deepEqual(current.mobilePreview, mobilePreview)
    },
    cleanup: async () => {},
    create: async ({ onAllocated, ...request }) => {
      assert.deepEqual(request, {
        id: m.id,
        purpose: 'preview',
        topology: 'path',
        mocked: undefined,
        login: undefined,
        ...options,
      })
      const replacement = { ...stand(), ...options, uuid: 'new-uuid', purpose: 'preview' }
      onAllocated(replacement)
      assert.deepEqual(m.mobilePreview, mobilePreview)
      return replacement
    },
  })

  assert.equal(attempts, 2)
  assert.deepEqual(m.mobilePreview, mobilePreview)
})

test('a failed or incomplete old-owner purge never allocates a new identity', async () => {
  const m = stand()
  let created = false
  const steps = {
    start: async () => {
      throw bindFailure()
    },
    cleanup: async () => {
      throw Object.assign(new Error('unresolved build'), { code: 'BUILD_UNRESOLVED' })
    },
    create: async () => {
      created = true
      return {}
    },
  }
  await assert.rejects(() => boot(m, true, steps), { code: 'BUILD_UNRESOLVED' })
  assert.equal(created, false)
  assert.equal(m.uuid, 'old-uuid')
})

test('cancellation during purge prevents another allocation', async (t) => {
  t.after(allowCleanup)
  const create = t.mock.fn()
  await assert.rejects(
    boot(stand(), true, {
      start: () => Promise.reject(bindFailure()),
      cleanup: requestCancellation,
      create,
    }),
    /Stand interrupted/
  )
  assert.equal(create.mock.callCount(), 0)
})

test('source change during recovery, non-bind errors and a final attempt still fail loudly', async () => {
  const changed = stand()
  const base = { cleanup: async () => {}, start: async () => Promise.reject(bindFailure()) }
  await assert.rejects(
    () => boot(changed, true, { ...base, create: async () => ({ sourceHash: 'other' }) }),
    /Source changed during bind recovery/
  )
  await assert.rejects(
    () =>
      boot(stand(), true, {
        ...base,
        start: async () => Promise.reject(new Error('unrelated failure')),
        create: async () => ({}),
      }),
    /unrelated failure/
  )
  let starts = 0
  let cleanups = 0
  await assert.rejects(
    () =>
      boot(stand(), true, {
        ...base,
        cleanup: async () => cleanups++,
        start: async () => {
          starts++
          throw bindFailure()
        },
        create: async () => ({ sourceHash: 'same-hash' }),
      }),
    /compose up failed/
  )
  assert.equal(starts, 3)
  assert.equal(cleanups, 2)
})

test('interrupted replacement preparation retains the new allocation for outer cleanup', async () => {
  const m = stand()
  await assert.rejects(
    () =>
      boot(m, true, {
        start: async () => {
          throw bindFailure()
        },
        cleanup: async (old) => {
          assert.equal(old.uuid, 'old-uuid')
        },
        create: async ({ id, purpose, onAllocated }) => {
          onAllocated({
            id,
            purpose,
            uuid: 'new-uuid',
            state: 'allocated',
            snapshot: '/new-source',
          })
          throw new Error('snapshot interrupted')
        },
      }),
    /snapshot interrupted/
  )
  assert.equal(m.uuid, 'new-uuid')
  assert.equal(m.state, 'allocated')
  assert.equal(m.snapshot, '/new-source')
  assert.equal(m.images, undefined)
  assert.equal(m.builds, undefined)
})
