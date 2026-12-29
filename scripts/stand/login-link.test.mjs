import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { issuer, prepareLogin } from './login-source.mjs'
import { cpSync, readFileSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after } from 'node:test'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEMO_EMAILS, DEMO_PASSWORD } from './demo-credentials.mjs'
import { destination } from './login-link.mjs'

const product = 'https://app-test.localhost:31234'
const worktree = mkdtempSync(join(tmpdir(), 'stand-pages-'))
after(() => rmSync(worktree, { recursive: true, force: true }))
function addPage(path, name = 'page.tsx') {
  const folder = join(worktree, 'apps/web/src/app/[locale]', path)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, name), 'export default function Page(){return null}')
}
for (const path of [
  '(dashboard)',
  'operations/(protected)/users',
  '(product-admin)/staff-panel/(protected)/organizations',
  '(product-admin)/staff-panel/(protected)/organizations/[id]',
  '(product-admin)/staff-panel/(protected)/organizations/[id]/members',
])
  addPage(path)
function stand() {
  return {
    worktree,
    origins: { product },
    localePrefix: '/en',
    consoleEnabled: true,
    consoleTopology: 'path',
    exercisedSettings: {
      locales: { enabled: ['en', 'ru'] },
      'product-admin': { alias: 'staff-panel' },
      'admin-console': { alias: 'operations' },
    },
    accounts: ['USER', 'SUPER_ADMIN'].map((role) => ({
      role,
      email: DEMO_EMAILS[role],
      id: role + '-id',
      password: DEMO_PASSWORD,
    })),
    organization: { userId: 'USER-id', role: 'ADMIN', id: 'my-org' },
  }
}

test('link targets the selected locale, configured panel and verified organization', () => {
  const m = stand()
  const staff = destination(m, 'staff', '/organizations/my-org/members?page=2', 'ru')
  assert.equal(staff.entry, product + '/ru/stand-login')
  assert.equal(staff.target, product + '/ru/staff-panel/organizations/my-org/members?page=2')
  assert.equal(staff.org, 'my-org')
  assert.equal(staff.role, 'USER')
  const operator = destination(m, 'console', '/users', 'en')
  assert.equal(operator.target, product + '/en/operations/users')
  assert.equal(operator.role, 'SUPER_ADMIN')
  assert.equal(destination(m, 'product', '/', 'ru').target, product + '/ru')
})

test('host panels use their own origin and bare routes with one served locale', () => {
  const m = stand()
  m.localePrefix = ''
  m.exercisedSettings.locales.enabled = ['ru']
  m.productAdminHost = true
  m.consoleTopology = 'host'
  m.origins.staff = 'https://staff-test.localhost:31234'
  m.origins.console = 'https://console-test.localhost:31234'
  for (const [area, path] of [
    ['staff', '/organizations'],
    ['console', '/users'],
  ]) {
    const link = destination(m, area, path, 'ru')
    assert.equal(link.entry, m.origins[area] + '/stand-login')
    assert.equal(link.target, m.origins[area] + path)
  }
  assert.throws(() => destination(m, 'console', '/users', 'en'))
})

test('refuses cross-site navigation, authentication actions and unprepared identities', () => {
  const m = stand()
  for (const path of [
    '//example.com',
    '/login',
    '/users/..',
    '/users%2fother',
    '/api/auth/logout',
    '/users?token=x',
    '/users#secret',
    '/users?next=https://example.com',
  ]) {
    assert.throws(() => destination(m, 'console', path, 'ru'))
  }
  assert.throws(() => destination(m, 'product', '/operations/users', 'ru'))
  assert.throws(() => destination(m, 'staff', '/organizations/other', 'ru'))
  m.accounts[0].pending = true
  assert.throws(() => destination(m, 'product', '/', 'ru'))
  m.accounts[1].email = 'another@example.com'
  assert.throws(() => destination(m, 'console', '/', 'ru'))
  m.consoleEnabled = false
  assert.throws(() => destination(m, 'console', '/users', 'ru'))
})

test('new protected pages and their own query parameters need no link registration', () => {
  const m = stand()
  const page = 'operations/(protected)/(reports)/revenue/[month]'
  const path = '/revenue/may?currency=EUR&breakdown=team'
  assert.throws(() => destination(m, 'console', path, 'ru'))
  addPage(page)
  assert.equal(destination(m, 'console', path, 'ru').target, product + '/ru/operations' + path)
  const sorted = '/users?sortBy=lastLoginAt&sortOrder=desc'
  assert.equal(destination(m, 'console', sorted, 'ru').target, product + '/ru/operations' + sorted)
  addPage('operations/(auth)/login')
  addPage('operations/(protected)/mutate', 'route.ts')
  for (const route of ['/login', '/mutate', '/revenue/%2e%2e', '/users?%74oken=private'])
    assert.throws(() => destination(m, 'console', route, 'ru'))
})

// Exercise the browser's first request without a network or a running Next server.
function firstRequest(code, entry, connections) {
  const exports = {}
  const window = { addEventListener() {} }
  window.top = window
  const location = new URL(entry + '#' + 'x'.repeat(43))
  let address
  const mocks = {
    react: { useEffect: (run) => run(), useState: () => [0] },
    'react/jsx-runtime': { jsx() {}, jsxs() {} },
    'next-intl': { useLocale: () => 'ru' },
    '@tanstack/react-query': { useQueryClient() {} },
    '@/shared/lib/csp/development-connections.json': { default: connections },
  }
  runInNewContext(code, {
    exports,
    require: (name) => mocks[name] ?? {},
    window,
    document: { addEventListener() {}, removeEventListener() {} },
    location,
    history: {
      replaceState() {
        location.hash = ''
      },
    },
    URL,
    AbortController: globalThis.AbortController,
    queueMicrotask: (run) => run(),
    fetch(url) {
      address = url
      return new Promise(() => {})
    },
  })
  exports.default()
  return address
}

test('public entry selects the right issuer even when Caddy adds a panel alias', async (t) => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')
  t.after(() => Object.defineProperty(process, 'platform', platform))
  Object.defineProperty(process, 'platform', { value: 'darwin' })
  for (const mobileNames of [false, true])
    for (const productAdminHost of [false, true])
      for (const consoleTopology of ['host', 'path'])
        for (const localePrefix of ['', '/ru'])
          await checkSites({ mobileNames, productAdminHost, consoleTopology, localePrefix })
})

async function checkSites(settings) {
  const { mobileNames, localePrefix } = settings
  const m = stand()
  const snapshot = mkdtempSync(join(worktree, 'snapshot-'))
  Object.assign(m, {
    snapshot,
    ...settings,
    sourceSettings: m.exercisedSettings,
    purpose: 'preview',
    topology: 'host',
    consoleSlug: 'operations',
    ports: { login: 31236 },
  })
  if (!localePrefix) m.sourceSettings.locales.enabled = ['ru']
  m.origins.staff = 'https://staff-test.localhost:31234'
  m.origins.console = 'https://console-test.localhost:31234'
  const src = join(snapshot, 'apps/web/src')
  for (const folder of [
    'app/[locale]/operations',
    'app/[locale]/(product-admin)/staff-panel',
    '_app',
    'shared/lib/csp',
  ])
    mkdirSync(join(src, folder), { recursive: true })
  const template = 'docker/testing/stand-login'
  cpSync(join(import.meta.dirname, '../..', template), join(snapshot, template), {
    recursive: true,
  })
  await prepareLogin(m, true)
  const read = (path) => readFileSync(join(src, path), 'utf8')
  const connections = JSON.parse(read('shared/lib/csp/development-connections.json'))
  const { outputText } = ts.transpileModule(read('_app/stand-login/index.tsx'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
  })
  for (const [area, path] of [
    ['product', '/'],
    ['console', '/users'],
    ['staff', '/organizations'],
  ]) {
    const { entry, origin } = destination(m, area, path, 'ru')
    const expected = issuer(m, origin)
    const alias = area === 'console' ? '/operations' : '/staff-panel'
    const physical = origin === product ? entry : origin + localePrefix + alias + '/stand-login'
    if (!mobileNames) assert.equal(connections[physical], expected)
    if (mobileNames || physical !== entry) assert.equal(connections[entry], undefined)
    assert.equal(firstRequest(outputText, entry, connections), expected + '/stand-grant')
  }
}
