import { statSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { root, resolveDependency, installationRequired, inputHash, outputHash } from './paths.mjs'

const receipt = resolve(root, '.amcore/api-e2e-prepared.json')
function stale(reason) {
  throw new Error(`${reason}. From the repository root run node scripts/api-e2e-ci.mjs --prepare`)
}
function read(path, missing) {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    missing(`Missing ${path}`)
  }
}
export function prepare() {
  execFileSync('pnpm', ['--filter', 'api', 'db:generate'], { cwd: root, stdio: 'inherit' })
  execFileSync('pnpm', ['--filter', '@amcore/shared', 'build'], { cwd: root, stdio: 'inherit' })
  mkdirSync(resolve(root, '.amcore'), { recursive: true })
  writeFileSync(receipt, JSON.stringify({ hash: inputHash(), outputs: outputHash() }))
}
export function checkInstall() {
  if (process.versions.node.split('.')[0] !== '24')
    throw new Error('API E2E supervision requires verified Node24')
  if (/max-old-space|forceExit|require|import/.test(process.env.NODE_OPTIONS || '')) {
    throw new Error('Incompatible inherited NODE_OPTIONS')
  }
  const packageManager = JSON.parse(readFileSync(resolve(root, 'package.json'))).packageManager
  const pnpm = execFileSync('pnpm', ['--version'], { cwd: root, encoding: 'utf8' }).trim()
  if (packageManager !== `pnpm@${pnpm}`)
    throw new Error(`Expected ${packageManager}, found pnpm@${pnpm}`)
  // pnpm 12 may prepend a package-manager document to the root lock; node_modules keeps only the application one.
  const wanted = readFileSync(resolve(root, 'pnpm-lock.yaml'), 'utf8')
  const installed = read(resolve(root, 'node_modules/.pnpm/lock.yaml'), installationRequired)
  if (wanted !== installed && !wanted.endsWith(`\n---\n${installed}`))
    installationRequired('Installed dependencies do not match pnpm-lock.yaml')
  resolveDependency('express')
}
export function preflight() {
  checkInstall()
  for (const file of ['apps/api/src/generated/prisma/client.ts', 'packages/shared/dist/index.js']) {
    if (!statSync(resolve(root, file), { throwIfNoEntry: false })?.isFile())
      stale(`Missing generated file ${file}`)
  }
  const raw = read(receipt, stale)
  let prepared
  try {
    prepared = JSON.parse(raw)
  } catch {
    stale('Invalid JSON in API E2E preparation receipt')
  }
  if (typeof prepared?.hash !== 'string' || typeof prepared.outputs !== 'string')
    stale('Incomplete API E2E preparation receipt')
  if (prepared.hash !== inputHash()) stale('API E2E preparation inputs changed')
  if (prepared.outputs !== outputHash()) stale('Generated Prisma or shared outputs changed')
}
