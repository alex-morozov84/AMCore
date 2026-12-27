import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { snapshot } from '../stand/snapshot.mjs'

const source = resolve(import.meta.dirname, '../..')
const fixture = await mkdtemp(join(tmpdir(), 'amcore-account-headless-'))
await snapshot(source, fixture)
// Stand snapshots need a Git source inventory; this temporary repository has no commits.
execFileSync('git', ['init', '--quiet'], { cwd: fixture })
await mkdir(join(fixture, 'apps/web/src/_pages/custom-account/ui'), { recursive: true })
await writeFile(
  join(fixture, 'apps/web/src/_pages/custom-account/ui/custom-account.tsx'),
  await readFile(join(import.meta.dirname, 'account-avatar-headless-client.tsx.fixture'))
)
await writeFile(
  join(fixture, 'apps/web/src/_pages/custom-account/index.ts'),
  "export { CustomAccount } from './ui/custom-account'\n"
)
const header = join(fixture, 'apps/web/src/_app/site-account-menu/index.ts')
const original = await readFile(header, 'utf8')
const swapped = original.replace(
  "export { AccountMenu as DashboardHeader } from '@/widgets/account-menu'",
  "export { CustomAccount as DashboardHeader } from '@/_pages/custom-account'"
)
if (swapped === original) throw new Error('Expected the default DashboardHeader export')
await writeFile(header, swapped)
await writeFile(
  join(fixture, 'apps/web/e2e/real-stack/account-avatar-headless.spec.ts'),
  await readFile(join(import.meta.dirname, 'account-avatar-headless.spec.ts.fixture'), 'utf8')
)
console.log(`Prepared custom-headless account fixture: ${fixture}`)
console.log(
  `Install: pnpm --dir ${fixture} install --ignore-scripts --no-frozen-lockfile\nRun: pnpm --dir ${fixture} stand e2e --lane real-stack -- account-avatar-headless.spec.ts`
)
