import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { parseCiPolicy, parseCiRole } from './ci-policy.mjs'
import { terminal } from './product-admin-placement.mjs'
import { validateProductAdminPlacement } from './settings-files.mjs'

export function git(cwd, ...args) {
  const options = { encoding: 'utf8', maxBuffer: 32 << 20 }
  return execFileSync('git', ['-C', cwd, ...args], options).trimEnd()
}

export const config = 'packages/shared/src/config'
const fields = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
const manifest = /^((apps\/[^/]+|packages\/[^/]+|docker\/migrator)\/)?package\.json$/

function packages(entries, path, data) {
  assert.equal(data?.constructor, Object, `Invalid manifest ${path}`)
  entries.set(path, true)
  for (const field of fields) {
    if (!Object.hasOwn(data, field)) continue
    assert.equal(data[field]?.constructor, Object, `Invalid ${path} ${field}`)
    for (const [name, version] of Object.entries(data[field])) {
      assert(typeof version === 'string', `Invalid ${path} ${field} ${name}`)
      entries.set(`${path} ${field} ${name}`, version)
    }
  }
}

export function snapshot(ref, role) {
  const files = new Map()
  for (const row of git('.', 'ls-tree', '-r', '-z', ref).split('\0').slice(0, -1)) {
    const at = row.indexOf('\t')
    files.set(row.slice(at + 1), row.slice(0, at))
  }
  function read(path) {
    assert(files.get(path)?.startsWith('100'), `Expected regular file ${ref}:${path}`)
    return git('.', 'show', `${ref}:${path}`)
  }
  assert.equal(parseCiRole(read('PROJECT_CONTEXT.md')), role)
  const policy = 'ci/product.json'
  const { mode } = parseCiPolicy(files.has(policy) ? read(policy) : null)
  const { parse } = createRequire(import.meta.url)('yaml')
  const workspace = parse(read('pnpm-workspace.yaml'), { prettyErrors: false }).packages
  assert.deepEqual(workspace, ['apps/*', 'packages/*', 'docker/migrator'], 'Review workspace scope')
  const admin = JSON.parse(read(`${config}/product-admin.json`))
  assert.deepEqual(validateProductAdminPlacement(admin), [], 'Invalid product-admin settings')
  const prefix = `apps/web/src/app/[locale]/(product-admin)/${admin.alias}`
  const entries = new Map()
  for (const [path, blob] of files) {
    if (manifest.test(path)) packages(entries, path, JSON.parse(read(path)))
    if (!path.startsWith(`${prefix}/`)) continue
    const key = path.slice(prefix.length)
    if (terminal.test(key.split('/').at(-1)) && !/\/[_.]/.test(key)) {
      assert(blob.startsWith('100'), `Expected regular route ${ref}:${path}`)
      entries.set(key, blob)
    }
  }
  return { entries, files, mode }
}

export function compareEntries(inputs, report) {
  const keys = new Set(inputs.flatMap(({ entries }) => [...entries.keys()]))
  for (const key of keys) {
    const [b, p, u, r] = inputs.map(({ entries }) => entries.get(key))
    const both = p !== u && p !== b && u !== b
    const expected = p === b ? u : p
    if (r === undefined && (both ? p !== undefined && u !== undefined : expected !== undefined))
      report(2, `Missing ${key}`)
    else if (key.startsWith('/') && p && u && r) {
      if (both || r !== expected) report(1, `Check product and release edits to ${key}`)
    } else if (both || r !== expected) {
      const actual = r === undefined ? 'deleted' : r === p ? 'product' : r === u ? 'release' : 'new'
      const side = p === u ? 'both agree' : p === b ? 'release' : 'product'
      report(1, `${key} — ${both ? 'both changed' : side}, got ${actual}`)
    }
  }
}
