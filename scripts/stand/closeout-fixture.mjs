import { cp, mkdtemp, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { root } from './state.mjs'

const inputs = [
  'scripts/stand',
  'scripts/resources',
  'scripts/runner-disk/policy.mjs',
  'scripts/lib/settings-files.mjs',
  'packages/shared/src/constants/locales.ts',
]
const sources = { recursive: true, filter: (file) => !file.endsWith('.test.mjs') }

export async function closeoutFixture(prefix) {
  const fixture = await mkdtemp(join(tmpdir(), prefix))
  try {
    for (const path of inputs) await cp(join(root, path), join(fixture, path), sources)
    await symlink(join(root, 'node_modules'), join(fixture, 'node_modules'), 'dir')
    return fixture
  } catch (error) {
    await rm(fixture, { recursive: true, force: true })
    throw error
  }
}
