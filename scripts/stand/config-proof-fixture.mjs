import { after } from 'node:test'
import { randomUUID } from 'node:crypto'
import { readFile, rename, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { consoleEdgeFiles } from '../lib/console-edge.mjs'
import { productAdminEdgeFiles } from '../lib/product-admin-edge.mjs'
import { commit } from '../lib/committed-copy-fixture.mjs'
import { createWorkingTreeCopy } from '../lib/working-tree-fixture.mjs'
import { root } from './state.mjs'

const copies = new Map()
const cleanup = []
after(() => cleanup.forEach((remove) => remove()))

async function preparePlacement(root, staff, consoleMode) {
  // A product alias that works in path mode may be invalid or collide on an HTTPS host.
  const suffix = randomUUID().slice(0, 12)
  const routes = join(root, 'apps/web/src/app/[locale]')
  for (const [name, mode, alias, directory] of [
    ['product-admin', staff, `proof-staff-${suffix}`, join(routes, '(product-admin)')],
    ['admin-console', consoleMode, `proof-console-${suffix}`, routes],
  ]) {
    const file = join(root, 'packages/shared/src/config', `${name}.json`)
    const settings = JSON.parse(await readFile(file, 'utf8'))
    await rename(join(directory, settings.alias), join(directory, alias))
    await writeFile(file, JSON.stringify({ ...settings, mode, alias }, null, 2) + '\n')
  }
  consoleEdgeFiles(root, true)
  productAdminEdgeFiles(root, true)
}

async function prepare(staff, consoleMode) {
  const copy = createWorkingTreeCopy(root)
  cleanup.push(copy.cleanup)
  await preparePlacement(copy.root, staff, consoleMode)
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
