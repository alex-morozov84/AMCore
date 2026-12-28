import { chmod, lstat, mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { run } from './process.mjs'
import { readSnapshotSource } from './snapshot-source.mjs'

const excluded = new Set([
  '.git',
  '.worktrees',
  '.amcore',
  'node_modules',
  '.next',
  'dist',
  'build',
  'coverage',
  '.turbo',
  '.pnpm-store',
  '.claude',
  '.codex',
  '.agents',
  '.ssh',
  'secrets',
  'generated',
])
export function admitSource(path) {
  const parts = path.split('/')
  return (
    parts[0] !== 'ai' &&
    !parts.some(
      (p) =>
        excluded.has(p) ||
        (p.startsWith('.env') && p !== '.env.example') ||
        ['.npmrc', '.netrc', '.envrc', 'id_rsa', 'id_ed25519'].includes(p) ||
        p.startsWith('playwright-report') ||
        p.startsWith('test-results') ||
        /\.(pem|key|log|tsbuildinfo)$/.test(p)
    )
  )
}
async function prepareSourceDirectory(path, prepared) {
  if (prepared.has(path)) return
  await prepareSourceDirectory(dirname(path), prepared)
  await mkdir(path)
  await chmod(path, 0o755)
  prepared.add(path)
}

async function collect(root, destination) {
  const files = (
    await run('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
      cwd: root,
      capture: true,
    })
  )
    .split('\0')
    .filter(Boolean)
    .filter(admitSource)
    .sort()
  const hash = createHash('sha256')
  const prepared = new Set([destination])
  for (const file of files) {
    const source = await readSnapshotSource(root, file)
    if (!source) continue
    hash.update(file).update('\0').update(source.content).update('\0')
    if (destination) {
      const target = join(destination, file)
      await prepareSourceDirectory(dirname(target), prepared)
      await writeFile(target, source.content, { mode: source.mode })
      await chmod(target, source.mode)
    }
  }
  return hash.digest('hex')
}

// Compare with the validated checkout, including the reasons for closing each action.
export async function assertSnapshotAccess(
  dir,
  expected,
  advice = 'Use a fresh ID, or a separate checkout for pnpm local'
) {
  let saved
  try {
    const file = await readSnapshotSource(dir, 'packages/shared/src/config/product-access.json')
    if (file) saved = JSON.parse(file.content)
  } catch {
    // Do not include file contents from a JSON parse error.
  }
  if (!isDeepStrictEqual(saved, expected))
    throw new Error(`Stand access changed or product-access.json is unreadable. ${advice}`)
}

export async function snapshot(root, destination, expectedAccess) {
  // Resolve external aliases such as macOS /var once, while refusing a symlink as the checkout itself.
  const rootInfo = await lstat(root, { bigint: true })
  if (!rootInfo.isDirectory())
    throw new Error('Snapshot checkout must be a directory, not a symlink')
  const sourceRoot = await realpath(root)
  const sourceInfo = await lstat(sourceRoot, { bigint: true })
  if (sourceInfo.dev !== rootInfo.dev || sourceInfo.ino !== rootInfo.ino)
    throw new Error('Snapshot checkout changed during resolution')
  if (!destination) return collect(sourceRoot)
  await mkdir(dirname(destination), { recursive: true })
  const staging = await mkdtemp(join(dirname(destination), '.snapshot-'))
  try {
    const hash = await collect(sourceRoot, staging)
    if (expectedAccess) await assertSnapshotAccess(staging, expectedAccess)
    await rename(staging, destination)
    return hash
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}
