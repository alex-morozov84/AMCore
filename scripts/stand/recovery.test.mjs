import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, rm, access, writeFile, readdir } from 'node:fs/promises'
import { root, directory, load, save } from './state.mjs'
import { run } from './process.mjs'
import { recover } from './recovery.mjs'

test('hard crash keeps its lease; concurrent explicit recovery has one writer and never queries Docker for mocks', async () => {
  const id = `crash-${randomUUID()}`
  const dir = directory(id)
  const attempt = randomUUID()
  const program = `
    const { lease, save } = await import(${JSON.stringify(`${root}/scripts/stand/state.mjs`)});
    await lease(${JSON.stringify(id)}, 'crash-proof');
    await save({ version: 1, id: ${JSON.stringify(id)}, uuid: ${JSON.stringify(randomUUID())},
      attempt: ${JSON.stringify(attempt)}, worktree: ${JSON.stringify(root)}, mocked: true,
      purpose: 'e2e', topology: 'path', snapshot: ${JSON.stringify(`${dir}/source-${attempt}`)}, state: 'allocated' });
    setInterval(() => {}, 1000);
  `
  const running = run(process.execPath, ['--input-type=module', '-e', program], { capture: true })
  const ended = assert.rejects(running, /SIGKILL/)
  let pid
  try {
    for (let n = 0; n < 100; n++) {
      const owner = await readFile(`${dir}/lease/owner.json`, 'utf8')
        .then(JSON.parse)
        .catch(() => undefined)
      const manifest = await load(id).catch(() => undefined)
      if (owner && manifest) {
        pid = owner.pid
        break
      }
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    assert.ok(pid, 'controller did not initialize')
    process.kill(pid, 'SIGKILL')
    await ended
    await access(`${dir}/lease/owner.json`)
    const stale = await load(id)
    const builds = [{ invocation: randomUUID(), state: 'pending' }]
    await save({ ...stale, builds })
    await assert.rejects(() => recover(id, true, { expected: stale }), /record changed/)
    assert.deepEqual((await load(id)).builds, builds)
    const verdicts = await Promise.allSettled([recover(id, true), recover(id, true)])
    assert.equal(
      verdicts.filter((v) => v.status === 'fulfilled').length,
      1,
      verdicts.map((v) => v.reason?.message).join(' | ')
    )
    assert.equal((await load(id)).state, 'purged')
    assert.deepEqual((await load(id)).builds, builds)
    await assert.rejects(() => access(`${dir}/lease`), { code: 'ENOENT' })
    await assert.rejects(() => access(`${dir}/recovery`), { code: 'ENOENT' })
  } finally {
    if (pid) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {
        /* Already exited. */
      }
    }
    await rm(dir, { recursive: true, force: true })
  }
})

test('interrupted mobile user without operator preparation stops even after losing its IP', async (t) => {
  const id = 'legacy-wifi-' + randomUUID()
  const dir = directory(id)
  t.after(() => rm(dir, { recursive: true, force: true }))
  // The child exits with a real lease. Only Docker resources are simulated.
  const program = `
    import {lease} from './scripts/stand/state.mjs'
    await lease('${id}', 'mobile-preview')
  `
  await run(process.execPath, ['--input-type=module', '-e', program], { cwd: root })
  const file = dir + '/lease/owner.json'
  const owner = JSON.parse(await readFile(file, 'utf8'))
  const attempt = randomUUID()
  const m = {
    version: 1,
    id,
    uuid: randomUUID(),
    attempt,
    worktree: root,
    mocked: true,
    purpose: 'preview',
    topology: 'path',
    snapshot: dir + '/source-' + attempt,
    state: 'app-ready',
    fixtureProfile: 'user',
    consoleEnabled: true,
    operatorMfa: true,
    mobileNames: true,
    mobilePreview: { token: owner.token, address: '192.0.2.1' },
    organization: { id: randomUUID() },
  }
  const restore = (...extra) =>
    run(process.execPath, ['scripts/stand.mjs', 'recover', '--id', id, ...extra], {
      cwd: root,
      capture: true,
    })
  await save(m)
  await assert.rejects(restore, /Recorded mobile IP is unavailable/)
  await save({ ...m, operatorMfa: false })
  await writeFile(file, JSON.stringify({ ...owner, worktree: root + '/other' }))
  await assert.rejects(restore, /Incomplete recovery identity/)
  for (const birth of [123, '123', {}, ' ', ['Mon Jan  1 00:00:00 2024']]) {
    const malformed = JSON.stringify({ ...owner, birth, pid: process.pid })
    await writeFile(file, malformed)
    await assert.rejects(restore, /Invalid stand owner identity/)
    assert.equal(await readFile(file, 'utf8'), malformed)
    assert.equal((await load(id)).state, 'app-ready')
  }
  await writeFile(file, JSON.stringify(owner))
  assert.match(await restore(), /stopped with data retained.*fresh preview ID/)
  const retained = await load(id)
  assert.equal(retained.state, 'stopped')
  assert.deepEqual(retained.organization, m.organization)
  assert.equal(retained.operatorMfa, false)
  await assert.rejects(access(dir + '/lease'), { code: 'ENOENT' })
  const before = await readdir(dir)
  const missing = /No lease.*status.*--diagnostics/
  await assert.rejects(restore, missing)
  await assert.rejects(restore('--mobile-ip', '192.0.2.1'), missing)
  await assert.rejects(recover(id, false), missing)
  assert.deepEqual(await load(id), retained)
  assert.deepEqual(await readdir(dir), before)
  await rm(dir + '/manifest.json')
  await writeFile(dir + '/mobile-preview.log', 'failed')
  await assert.rejects(restore, /No lease.*mobile-preview.log/)
  await assert.rejects(access(dir + '/manifest.json'), { code: 'ENOENT' })
})
