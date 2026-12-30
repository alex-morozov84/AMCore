import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { children, run, signalLeader, stopChildren } from './process.mjs'
import { directory, lease, load } from './state.mjs'
import { missing, readOwner } from './lease-status.mjs'
import { setTimeout as delay } from 'node:timers/promises'
import { cleanup, discover } from './ownership.mjs'
import { unresolvedBuilds } from './build-intent.mjs'
import { assertNoSurvivors } from './survivors.mjs'

const drainMs = process.env.GITHUB_ACTIONS === 'true' ? 60_000 : 600_000

async function finish(id, child, result, sent, observed) {
  if (child && !child.standClosed && !sent) {
    // Let the checked leader finish its build before escalating a failed test.
    signalLeader(child, 'SIGTERM')
    await Promise.race([result, delay(drainMs, undefined, { ref: false })])
  }
  await stopChildren()
  await result
  const held = await lease(id, 'down')
  try {
    const current = await load(id).catch(missing)
    if (observed && current && current.state !== 'purged')
      await cleanup(await held.check(observed, false), true)
  } finally {
    await held.release()
  }
}

for (const [state, signal] of [
  ['allocated', 'SIGINT'],
  ['configured', 'SIGTERM'],
  ['infrastructure-ready', 'SIGINT'],
  ['migrated', 'SIGTERM'],
  ['app-ready', 'SIGTERM'],
])
  test(`startup ${signal} at ${state} waits for children and verifies own removal`, async () => {
    const id = `signal-${randomUUID()}`
    let exited = false,
      sent = false,
      failure
    const result = run(process.execPath, ['scripts/stand.mjs', 'e2e', '--id', id])
      .then(
        () => undefined,
        (error) => error
      )
      .finally(() => {
        exited = true
      })
    const child = [...children].at(-1)
    let m
    try {
      // A cold Docker dependency/build/export can exceed four minutes; this is
      // a phase-arrival deadline, separate from the signal/removal assertions.
      const deadline = Date.now() + 600_000
      while (Date.now() < deadline) {
        m = await load(id).catch((error) => {
          if (error.code !== 'ENOENT') throw error
        })
        if (exited) throw (await result) ?? Error(`Startup exited before ${state}`)
        if (m?.state === state) break
        // A failed start purges itself and never reaches a later phase: stop waiting.
        if (m?.state === 'purged') break
        await new Promise((resolve) => setTimeout(resolve, 10))
      }
      if (m?.state === 'purged') throw (await result) ?? Error(`Purged before ${state}`)
      assert.equal(m?.state, state, 'startup never reached requested interruption phase')
      if (state === 'configured')
        await assert.rejects(
          () =>
            run(process.execPath, ['scripts/stand.mjs', 'down', '--id', id, '--purge'], {
              capture: true,
            }),
          /busy/
        )
      const owner = await readOwner(id)
      assert.equal(owner.pid, child.pid)
      assert.equal(owner.birth, child.standLeaderStarted)
      assert.equal((await load(id)).state, state, 'phase advanced before the signal')
      signalLeader(child, signal)
      sent = true
      const error = await Promise.race([
        result,
        delay(drainMs, undefined, { ref: false }).then(() => {
          throw Error('Stand did not stop')
        }),
      ])
      assert.match(error?.message ?? '', signal === 'SIGINT' ? /130/ : /143/)
      m = await load(id)
      await assert.rejects(() => readFile(`${directory(id)}/lease/owner.json`), { code: 'ENOENT' })
      await assertNoSurvivors(m)
      assert.deepEqual(await discover(m, false), { container: [], network: [], volume: [] })
      if (unresolvedBuilds(m).length) {
        assert.equal(m.state, 'cleanup-incomplete')
        assert.equal(m.cleanup.code, 'BUILD_UNRESOLVED')
        assert.fail('Build remains unconfirmed. Keep the record for owner recovery.')
      }
      assert.equal(m.state, 'purged')
    } catch (error) {
      failure = error
      console.error(
        `Stand ${id} stopped at ${m?.state ?? 'unknown'} before ${state}: ${error.message}`
      )
    } finally {
      try {
        await finish(id, child, result, sent, m)
      } catch (error) {
        if (failure) console.error(`Additional cleanup failure: ${error.message}`)
        else failure = error
      }
    }
    if (failure) throw failure
  })
