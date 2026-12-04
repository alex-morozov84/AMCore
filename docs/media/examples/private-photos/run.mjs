import { spawnSync } from 'node:child_process'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const api = fileURLToPath(new URL('../../../../apps/api/', import.meta.url))

function run(cwd, args) {
  const result = spawnSync(process.execPath, args, { cwd, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run(root, ['scripts/api-e2e-ci.mjs', '--prepare'])
run(api, [
  '--experimental-vm-modules',
  'node_modules/jest/bin/jest.js',
  '--config',
  'jest-e2e.config.js',
  '--runInBand',
  '--runTestsByPath',
  'test/private-photo-example.e2e-spec.ts',
])
