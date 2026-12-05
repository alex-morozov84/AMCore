import { after } from 'node:test'
import { readFile, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { commit } from '../lib/committed-copy-fixture.mjs'
import { createWorkingTreeCopy } from '../lib/working-tree-fixture.mjs'
import { root } from './state.mjs'

const copies = new Map()
const cleanup = []
after(() => cleanup.forEach((remove) => remove()))

async function prepare(staff, consoleMode) {
  const copy = createWorkingTreeCopy(root)
  cleanup.push(copy.cleanup)
  for (const [name, mode] of [
    ['product-admin', staff],
    ['admin-console', consoleMode],
  ]) {
    const file = join(copy.root, 'packages/shared/src/config', `${name}.json`)
    const settings = JSON.parse(await readFile(file, 'utf8'))
    if (settings.mode !== mode)
      await writeFile(file, JSON.stringify({ ...settings, mode }, null, 2) + '\n')
  }
  commit(copy.root)
  await symlink(join(root, 'node_modules'), join(copy.root, 'node_modules'), 'dir')
  const modules = ['create', 'config', 'state'].map(
    (name) => import(pathToFileURL(join(copy.root, 'scripts/stand', `${name}.mjs`)).href)
  )
  const [{ create }, { configuration }, { directory }] = await Promise.all(modules)
  return { create, configuration, directory, root: copy.root }
}

export function placementFixture(staff, consoleMode) {
  const key = `${staff}/${consoleMode}`
  if (!copies.has(key)) copies.set(key, prepare(staff, consoleMode))
  return copies.get(key)
}
