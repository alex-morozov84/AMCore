import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

export function activeTarget() {
  const m = JSON.parse(
    execFileSync(process.execPath, [join(sourceRoot(), 'scripts/stand/active.mjs')], {
      encoding: 'utf8',
      env: verifierEnvironment({
        AMCORE_STAND_MANIFEST: process.env.AMCORE_STAND_MANIFEST,
        AMCORE_STAND_TOKEN: process.env.AMCORE_STAND_TOKEN,
      }),
    })
  )
  if (m.purpose !== 'e2e' || !m.relay || !m.runToken) throw new Error('Not an admitted e2e stand')
  return m
}
// Browser language drives locale negotiation before an account has a saved preference.
export function browserLocaleOptions({ baseLocale }, locale = baseLocale) {
  return { locale }
}

export function testOptions() {
  const m = activeTarget()
  let baseURL = m.lane === 'product-admin-real-stack' ? m.origins.staff : m.origins.product
  if (m.lane === 'console-real-stack') baseURL = m.origins.console
  return {
    baseURL,
    ...browserLocaleOptions(m),
    proxy: { server: m.relay },
    launchOptions: {
      proxy: { server: m.relay },
      args: [
        '--proxy-bypass-list=<-loopback>',
        ...(m.mockTls ? [`--ignore-certificate-errors-spki-list=${m.mockTls.pin}`] : []),
      ],
    },
    ignoreHTTPSErrors: m.topology === 'host' && !m.mockTls,
  }
}
export function outputPaths() {
  const m = activeTarget()
  const dir = `${m.worktree}/.amcore/stands/${m.id}`
  const reporter = standReporters(m, dir)
  if (process.env.AMCORE_BROWSER_REPORT)
    reporter.push([join(m.snapshot, 'apps/web/e2e/support/browser-results.mjs')])
  return {
    outputDir: `${dir}/test-results`,
    reporter,
  }
}
export function standReporters(m, dir) {
  // Active disposable MFA can display one-use secrets; HTML steps retain fill values.
  if (m.purpose === 'e2e' && !m.mocked) return [['list', { printSteps: false }]]
  // HTML/blob reports record built-in page.goto step URLs even when trace/video are off.
  // The rendered-mail fixture visits one-use secrets; keep only step-free console results.
  return [
    'organization-setup',
    'organization-access',
    'organization-provisioning',
    'support-mail-path',
    'support-mail-host',
    'product-admin-closed-signup',
    'product-admin-oauth',
    'product-admin-oauth-path',
  ].includes(m.fixtureProfile)
    ? [['list', { printSteps: false }]]
    : [['list'], ['html', { open: 'never', outputFolder: `${dir}/report` }]]
}
export function guardedExec(service, ...args) {
  const m = activeTarget()
  const lease = JSON.parse(
    readFileSync(`${m.worktree}/.amcore/stands/${m.id}/lease/owner.json`, 'utf8')
  )
  if (lease.token !== m.runToken) throw new Error('Run lease lost')
  return execFileSync(
    process.execPath,
    [join(sourceRoot(), 'scripts/stand/exec.mjs'), service, ...args],
    {
      encoding: 'utf8',
      env: verifierEnvironment({
        AMCORE_STAND_MANIFEST: process.env.AMCORE_STAND_MANIFEST,
        AMCORE_STAND_TOKEN: process.env.AMCORE_STAND_TOKEN,
      }),
    }
  )
}

function sourceRoot() {
  const cwd = process.cwd()
  return cwd.endsWith('/apps/web') ? resolve(cwd, '../..') : cwd
}

function verifierEnvironment(extra) {
  // Bootstrap only the common verifier; Docker/process children apply its
  // centralized environment policy after authenticating the active lease.
  return { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, ...extra }
}

export function guardedSql(query, variables = {}) {
  return guardedExec(
    'postgres',
    'psql',
    '-c',
    query,
    '--stand-variables',
    JSON.stringify(variables)
  )
}
