import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { consoleFixture, requireBrowserTestOwner, specPattern } from '../e2e-ci-plan.mjs'
import { selectCiGroups } from './ci-selection.mjs'
import { inheritedBrowserChanges } from './inherited-browser-changes.mjs'
import { git } from './fork-update-tree.mjs'
import {
  configuredBrowserCases,
  configuredConsoleFixtureDigest,
  fixturePrerequisite,
  isFixtureCase,
  requireConfiguredBaseCases,
} from './configured-browser-cases.mjs'

const role = 'downstream-product'

function changes(from, to, label) {
  const paths = new Set([...from.keys(), ...to.keys()])
  const files = [...paths].filter((f) => f.startsWith('apps/web/e2e/') && from.get(f) !== to.get(f))
  console.log(label, files.join('\n'))
  return files.filter((f) => specPattern.test(f) && to.has(f))
}

export function checkOwners([b, p, u, r], root, base, report) {
  const { mode } = p
  const groups = selectCiGroups({ role, mode, areas: {}, integration: true, diffComplete: true })
  if (groups.web !== 'runtime') report(1, `${mode} has no runtime proof. Run browser checks.`)
  const incoming = changes(b.files, u.files, 'Incoming tests')
  const changed = changes(p.files, r.files, 'Product changes')
  const adapted = incoming.filter((f) => r.files.has(f) && r.files.get(f) !== u.files.get(f))
  if (adapted.length) report(1, `Check release cases in ${adapted.join('\n')}`)
  const head = git('.', 'rev-parse', 'HEAD')
  const source = { base, head, checkout: head }
  const additions = changed.filter((file) => !p.files.has(file))
  const required = []
  for (const file of new Set([...incoming, ...changed])) {
    const blob = r.files.get(file)
    if (!blob) {
      const sourceBlob = u.files.get(file)
      const moved =
        sourceBlob.startsWith('100') && additions.find((dest) => r.files.get(dest) === sourceBlob)
      if (moved || (b.files.has(file) && p.files.has(file)))
        report(1, `Check release assertions from ${file} → ${moved ?? 'removed'}`)
      else report(2, `Missing incoming spec ${file}`)
    } else if (!blob.startsWith('100')) report(2, `Invalid spec ${file}`)
    else {
      try {
        requireBrowserTestOwner(root, [file], role)
        required.push(file)
      } catch (error) {
        const original = b.files.get(file)
        const same = original && original === p.files.get(file) && blob === u.files.get(file)
        if (same && head !== base && inheritedBrowserChanges('.', source, [file]).length) continue
        report(head === base && same ? 1 : 2, error.message)
      }
    }
  }
  return required
}

async function plans(root) {
  const file = pathToFileURL(join(root, 'scripts/product-admin-e2e-plan.mjs'))
  return (await import(file.href)).productAdminE2ePlans
}

function checkSkips(lane, before, cases, fixture, report) {
  for (const item of cases) {
    const previous = before.find((x) => x.caseId === item.caseId && x.file === item.file)
    if (previous?.skipReason === item.skipReason) continue
    if (previous?.skipReason && item.skipReason)
      report(1, `Check skip in ${lane}: ${item.file} ${item.caseId}`)
    if (!fixturePrerequisite(item)) continue
    const owner = fixture?.project === 'real-stack' ? 'configured-standard' : 'configured-console'
    if (owner !== lane || !isFixtureCase(item, fixture))
      report(2, `Unassigned ${item.skipReason} in ${lane}: ${item.file} ${item.caseId}`)
  }
}

export async function checkCases(base, root, source, before, after, required, report) {
  const identity = ({ run }) => ({ source, run, attempt: '1' })
  const fixture = consoleFixture(root)
  const old = await plans(base)
  const current = await plans(root)
  for (const lane of Object.keys(before.lanes)) {
    if (!after.lanes[lane] || !isDeepStrictEqual(old[lane], current[lane]))
      report(1, `Check removed or changed browser group ${lane}`)
  }
  for (const [lane, cases] of Object.entries(after.lanes))
    checkSkips(lane, before.lanes[lane] ?? [], cases, fixture, report)
  const collected = Object.values(after.lanes).flat()
  const listed = new Set(collected.map(({ file }) => `apps/web/${file}`))
  for (const file of required) if (!listed.has(file)) report(2, `Unlisted spec ${file}`)
  try {
    configuredBrowserCases(root, identity(after), after)
    configuredConsoleFixtureDigest(root, after)
    requireConfiguredBaseCases(identity(before), before, after, fixture)
  } catch (error) {
    report(2, error.message)
  }
}
