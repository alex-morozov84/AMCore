import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  symlinkSync,
  rmSync,
  cpSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from '../api-e2e/paths.mjs'

test('fresh-job receipt refuses missing, stale and changed generated outputs before execution', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'api-e2e-admission-'))
  try {
    for (const name of [
      'scripts/api-e2e',
      'apps/api/prisma',
      'apps/api/src/generated/prisma',
      'packages/shared/src',
      'packages/shared/dist',
      '.amcore',
    ])
      mkdirSync(join(directory, name), { recursive: true })
    for (const name of ['paths.mjs', 'prepare.mjs'])
      cpSync(join(root, 'scripts/api-e2e', name), join(directory, 'scripts/api-e2e', name))
    for (const name of [
      'package.json',
      'pnpm-lock.yaml',
      'apps/api/package.json',
      'apps/api/jest-e2e.config.js',
      'apps/api/jest-swc.config.cjs',
      'apps/api/prisma.config.ts',
      'apps/api/tsconfig.json',
      'packages/shared/package.json',
      'packages/shared/tsconfig.json',
      'packages/shared/tsdown.config.ts',
    ])
      cpSync(join(root, name), join(directory, name))
    const cli = 'scripts/api-e2e-ci.mjs'
    cpSync(join(root, cli), join(directory, cli))
    // No resources, planner or runner in this copy. Neither success nor failure may load them.
    const checkCli = (reason, args = ['--check-install']) => {
      const result = spawnSync(process.execPath, [cli, ...args], {
        cwd: directory,
        encoding: 'utf8',
        env: { ...process.env, API_E2E_OUTPUT: join(directory, 'reports') },
      })
      assert.equal(result.status, reason ? 1 : 0, result.stderr)
      if (reason) assert.match(result.stderr, reason)
      assert.doesNotMatch(result.stderr, /--prepare/)
      assert.throws(() => readFileSync(join(directory, 'reports/plan.json')), { code: 'ENOENT' })
    }
    for (const other of ['--prepare', '--plan=1', '--runTestsByPath', '--check-install'])
      checkCli(/Use --check-install alone/, [other, '--check-install'])
    const checkMissing = (reason) => {
      checkCli(reason)
      checkCli(reason, ['--plan=1'])
    }
    checkMissing(/jest.*pnpm install/)
    const modules = join(directory, 'apps/api/node_modules')
    mkdirSync(modules)
    symlinkSync(join(root, 'apps/api/node_modules/jest'), join(modules, 'jest'))
    checkMissing(/lock.yaml.*pnpm install/)
    const installed = 'node_modules/.pnpm/lock.yaml'
    mkdirSync(join(directory, 'node_modules/.pnpm'), { recursive: true })
    cpSync(join(root, installed), join(directory, installed))
    checkMissing(/express.*pnpm install/)
    symlinkSync(join(root, 'apps/api/node_modules/express'), join(modules, 'express'))
    const wanted = join(directory, 'pnpm-lock.yaml')
    const original = readFileSync(wanted)
    const application = readFileSync(join(directory, installed), 'utf8')
    writeFileSync(wanted, application)
    checkCli()
    writeFileSync(wanted, 'manager: fixture\n---\n' + application)
    checkCli(null, ['--', '--check-install'])
    for (const section of ['packages', 'snapshots']) {
      const extra = application.replace(section + ':\n', section + ':\n  extra@1.0.0: {}\n')
      assert.notEqual(extra, application)
      writeFileSync(wanted, extra)
      checkMissing(/Installed dependencies do not match/)
    }
    writeFileSync(wanted, original)
    const manager = join(directory, 'package.json')
    const manifest = readFileSync(manager)
    writeFileSync(manager, '{}')
    checkCli(/Expected undefined, found pnpm@/)
    writeFileSync(manager, manifest)
    writeFileSync(join(directory, 'apps/api/src/generated/prisma/client.ts'), 'fixture')
    writeFileSync(join(directory, 'packages/shared/dist/index.js'), 'fixture')
    const { preflight } = await import(
      pathToFileURL(join(directory, 'scripts/api-e2e/prepare.mjs'))
    )
    const { inputHash, outputHash } = await import(
      pathToFileURL(join(directory, 'scripts/api-e2e/paths.mjs'))
    )
    const receipt = join(directory, '.amcore/api-e2e-prepared.json')
    assert.throws(preflight, /^(?!.*pnpm install).*Missing .*api-e2e-prepared.*--prepare/)
    for (const raw of ['null', '{}', '{']) {
      writeFileSync(receipt, raw)
      assert.throws(preflight, /^(?!.*pnpm install).*preparation receipt.*--prepare/)
    }
    const client = join(directory, 'apps/api/src/generated/prisma/client.ts')
    rmSync(client)
    assert.throws(preflight, /^(?!.*pnpm install).*client.ts.*--prepare/)
    writeFileSync(client, 'fixture')
    writeFileSync(receipt, JSON.stringify({ hash: inputHash(), outputs: outputHash() }))
    preflight()
    const builderPath = join(directory, 'packages/shared/tsdown.config.ts')
    const builderOriginal = readFileSync(builderPath)
    writeFileSync(builderPath, Buffer.concat([builderOriginal, Buffer.from('\n// changed target')]))
    assert.throws(preflight, /^(?!.*pnpm install).*inputs changed.*--prepare/)
    writeFileSync(builderPath, builderOriginal)
    preflight()
    const swcPath = join(directory, 'apps/api/jest-swc.config.cjs')
    const swcOriginal = readFileSync(swcPath)
    writeFileSync(
      swcPath,
      Buffer.concat([swcOriginal, Buffer.from('\n// changed compiler setting')])
    )
    assert.throws(preflight, /^(?!.*pnpm install).*inputs changed.*--prepare/)
    writeFileSync(swcPath, swcOriginal)
    preflight()
    // The installed lock must match the root lock's application document; a changed lock is stale.
    const lockPath = join(directory, 'pnpm-lock.yaml')
    const lockOriginal = readFileSync(lockPath)
    writeFileSync(lockPath, Buffer.concat([lockOriginal, Buffer.from('\n# changed lock')]))
    assert.throws(preflight, /^(?!.*--prepare).*pnpm-lock.yaml.*pnpm install/)
    writeFileSync(lockPath, lockOriginal)
    writeFileSync(join(directory, installed), lockOriginal)
    preflight()
    writeFileSync(join(directory, 'packages/shared/dist/index.js'), 'changed')
    assert.throws(preflight, /^(?!.*pnpm install).*outputs changed.*--prepare/)
    writeFileSync(join(directory, 'packages/shared/dist/index.js'), 'fixture')
    writeFileSync(join(directory, 'packages/shared/src/new.ts'), 'changed')
    assert.throws(preflight, /^(?!.*pnpm install).*inputs changed.*--prepare/)
    assert.equal(readFileSync(join(root, 'pnpm-lock.yaml')).length > 0, true)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
