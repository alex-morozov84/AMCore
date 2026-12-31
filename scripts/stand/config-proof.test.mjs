import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { rm, readFile, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { composeArguments, engine } from './docker.mjs'
import { panelHostnameLabel } from './hostnames.mjs'
import { create } from './create.mjs'
import {
  configuration,
  validateModel,
  labels,
  builtServices,
  sharesWatchTypeCheck,
} from './config.mjs'
import { directory, root } from './state.mjs'
import { sourceSettings } from './settings-policy.mjs'
import { placementFixture } from './config-proof-fixture.mjs'

const coreServices = ['api', 'migrate', 'postgres', 'redis', 'seed', 'web', 'worker']

function expectedPlacement(settings) {
  const staff = settings['product-admin'].mode
  const console = settings['admin-console'].mode
  return { staff, console, https: staff === 'host' || console === 'host' }
}

function expectedHostnames(m, settings, placement) {
  const suffix = m.uuid.replaceAll('-', '').slice(0, 12)
  const product = `app-${suffix}.localhost`
  const staffHost = placement.staff === 'host'
  return {
    CADDY_WEB_DOMAIN: product,
    CADDY_DOMAIN: staffHost ? `api.${product}` : `api-${suffix}.localhost`,
    ...(staffHost && {
      PRODUCT_ADMIN_HOSTNAME: `${panelHostnameLabel(settings['product-admin'].alias)}.${product}`,
    }),
    ...(placement.console === 'host' && {
      ADMIN_CONSOLE_HOSTNAME: staffHost
        ? `${panelHostnameLabel(settings['admin-console'].alias)}.${product}`
        : `${panelHostnameLabel(settings['admin-console'].alias)}-${suffix}.localhost`,
    }),
  }
}

function assertRenderedPlacement(m, services, settings, placement, extraServices = []) {
  const { staff, console, https } = placement
  assert.deepEqual(
    Object.keys(services).sort(),
    [...coreServices, ...(https ? ['caddy'] : []), ...extraServices].sort()
  )
  assert.equal(m.topology, https ? 'host' : 'path')
  assert.equal(m.productAdminHost, staff === 'host')
  assert.equal(m.consoleEnabled, console !== 'disabled')
  assert.equal(m.consoleTopology, console === 'host' ? 'host' : 'path')
  const ports = {
    web: ['web', 3000],
    api: ['api', 5002],
    redis: ['redis', 6379],
    ...(https && { caddy: ['tls', 443] }),
    ...(extraServices.includes('summary-grafana') && {
      'summary-grafana': [https ? 'metrics' : 'tls', 3000],
    }),
  }
  for (const [name, service] of Object.entries(services)) {
    const expected = ports[name]
    assert.deepEqual(
      (service.ports ?? []).map(({ host_ip, published, target }) => [
        host_ip,
        Number(published),
        target,
      ]),
      expected ? [['127.0.0.1', m.ports[expected[0]], expected[1]]] : []
    )
  }
  const names = expectedHostnames(m, settings, placement)
  const frontend = `${https ? 'https' : 'http'}://${names.CADDY_WEB_DOMAIN}:${https ? m.ports.tls : m.ports.web}`
  for (const name of ['web', 'api', 'worker'])
    assert.equal(services[name].environment.FRONTEND_URL, frontend)
  assert.equal(m.origins.product, frontend)
  assert.equal(
    m.origins.console,
    names.ADMIN_CONSOLE_HOSTNAME
      ? `https://${names.ADMIN_CONSOLE_HOSTNAME}:${m.ports.tls}`
      : undefined
  )
  assert.equal(
    m.origins.staff,
    names.PRODUCT_ADMIN_HOSTNAME
      ? `https://${names.PRODUCT_ADMIN_HOSTNAME}:${m.ports.tls}`
      : undefined
  )
  if (https) {
    for (const name of [
      'CADDY_WEB_DOMAIN',
      'CADDY_DOMAIN',
      'PRODUCT_ADMIN_HOSTNAME',
      'ADMIN_CONSOLE_HOSTNAME',
    ])
      assert.equal(services.caddy.environment[name], names[name])
  }
}

function assertCollectorPolicy(m, required) {
  const collector = m.model.services['mail-capture']
  if (!required) {
    const changed = globalThis.structuredClone(m)
    changed.model.services['mail-capture'] = {}
    assert.throws(() => validateModel(changed), /Unexpected setup mail collector/)
    return
  }
  assert.equal(collector.read_only, true)
  assert.equal(Object.hasOwn(collector, 'build'), false)
  for (const [field, values] of [
    ['read_only', [undefined, false, 'true', 1]],
    ['build', [undefined, null, false, {}, { context: m.snapshot }]],
    ['image', ['foreign:latest']],
    ['ports', [[{ target: 8099, published: '19099' }]]],
    ['volumes', [[{ type: 'volume', source: 'foreign', target: '/mail' }]]],
    [
      'environment',
      [{ ...collector.environment, AMCORE_SETUP_MAIL_CAPTURE_KEY: '<fake-wrong-key>' }],
    ],
  ]) {
    for (const value of values) {
      const changed = globalThis.structuredClone(m)
      changed.model.services['mail-capture'][field] = value
      assert.throws(() => validateModel(changed), /Unsafe setup mail collector/)
    }
  }
  const missing = globalThis.structuredClone(m)
  delete missing.model.services['mail-capture'].read_only
  assert.throws(() => validateModel(missing), /Unsafe setup mail collector/)
}

test('actual Compose rendering replaces poisoned ports/environment with owned local model', async () => {
  const id = `config-proof-${randomUUID()}`
  const before = { ...process.env }
  process.env.COMPOSE_DATABASE_URL = 'postgresql://foreign.invalid/db'
  process.env.MIGRATION_DATABASE_URL = 'postgresql://foreign.invalid/migrate'
  process.env.COMPOSE_FILE = 'foreign.yml'
  process.env.COMPOSE_PROFILES = 'backup,restore,monitoring'
  process.env.HEALTH_DISK_THRESHOLD_PERCENT = '0.4'
  try {
    const settings = await sourceSettings(root)
    const placement = expectedPlacement(settings)
    const m = await create({ id, purpose: 'e2e' })
    const base = join(m.snapshot, 'docker-compose.yml')
    const source = await readFile(base, 'utf8')
    assert.ok(source.includes('${HEALTH_DISK_THRESHOLD_PERCENT:-0.9}'))
    await writeFile(
      base,
      source.replace(
        '${HEALTH_DISK_THRESHOLD_PERCENT:-0.9}',
        '${HEALTH_DISK_THRESHOLD_PERCENT:-0.3}'
      )
    )
    await configuration(m)
    for (const name of ['api', 'worker'])
      assert.equal(m.model.services[name].environment.HEALTH_DISK_THRESHOLD_PERCENT, '0.9')
    const rendered = execFileSync(
      'docker',
      ['--host', m.engine.endpoint, ...composeArguments(m), 'config', '--format', 'json'],
      { env: process.env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10000 }
    )
    const { services } = JSON.parse(rendered)
    assertRenderedPlacement(m, services, settings, placement)
    for (const name of ['api', 'worker']) {
      const service = services[name]
      assert.equal(service.environment.HEALTH_DISK_THRESHOLD_PERCENT, '0.9')
      assert.equal(service.environment.STORAGE_DRIVER, 'local')
      assert.equal(service.environment.STORAGE_LOCAL_ROOT, '/app/uploads')
      const uploads = service.volumes.filter(({ target }) => target === '/app/uploads')
      assert.equal(uploads.length, 1)
      assert.equal(uploads[0].type, 'volume')
      assert.equal(uploads[0].source, 'local_storage')
    }
    for (const name of ['api', 'worker']) {
      for (const value of [undefined, '0.75']) {
        const changed = globalThis.structuredClone(m)
        if (value === undefined)
          delete changed.model.services[name].environment.HEALTH_DISK_THRESHOLD_PERCENT
        else changed.model.services[name].environment.HEALTH_DISK_THRESHOLD_PERCENT = value
        assert.throws(() => validateModel(changed), /Managed disk readiness/)
      }
    }
    assert.equal(m.model.services.postgres.ports, undefined)
    assert.equal(m.model.services.api.environment.GEOIP_ENABLED, 'false')
    const keys = m.model.services.api.environment.MFA_ENCRYPTION_KEYS
    assert.equal(m.model.services.api.environment.MFA_ACTIVE_KEY_ID, 'managed-e2e')
    assert.equal(m.model.services.worker.environment.MFA_ENCRYPTION_KEYS, keys)
    for (const service of ['web', 'seed', 'migrate']) {
      assert.equal(m.model.services[service].environment.MFA_ENCRYPTION_KEYS, undefined)
      assert.equal(m.model.services[service].environment.MFA_ACTIVE_KEY_ID, undefined)
    }
    assert.equal(
      m.model.services.api.environment.DATABASE_URL,
      m.model.services.migrate.environment.E2E_DATABASE_URL
    )
    const seed = m.model.services.seed
    assert.equal(seed.environment.DATABASE_URL, m.model.services.api.environment.DATABASE_URL)
    assert.equal(seed.build.target, 'build')
    assert.equal(seed.build.context, m.snapshot)
    assert.equal(seed.working_dir, '/app/apps/api')
    assert.equal(seed.user, 'node')
    assert.equal(seed.init, true)
    assert.deepEqual(seed.command, ['./node_modules/.bin/tsx', 'prisma/seed.ts'])
    assert.deepEqual(seed.build.labels, labels(m))
    assert.ok(builtServices.includes('seed'))
    assert.equal(m.model.services.migrate.build.target, 'migrator')
    for (const mutate of [
      (s) => {
        s.build.target = 'migrator'
      },
      (s) => {
        s.environment.DATABASE_URL = 'postgresql://foreign.invalid/db'
      },
      (s) => {
        s.command = ['node', '-e', 'process.exit(0)']
      },
      (s) => {
        s.user = 'root'
      },
      (s) => {
        s.ports = [{ host_ip: '127.0.0.1', published: 20001, target: 5002 }]
      },
      (s) => {
        s.volumes = [{ type: 'volume', source: 'foreign' }]
      },
      (s) => {
        delete s.build.labels['org.amcore.attempt']
      },
    ]) {
      const changed = globalThis.globalThis.structuredClone(m)
      mutate(changed.model.services.seed)
      assert.throws(() => validateModel(changed))
    }
    assert.equal(m.model.services.web.environment.API_URL, 'http://api:5002')
  } finally {
    process.env = before
    await rm(directory(id), { recursive: true, force: true })
  }
})

for (const mode of ['path', 'host']) {
  test(`support-mail-${mode} renders its closed, internal-mail topology`, async () => {
    // The host profile must switch the copied Console from path to host itself.
    const { create, configuration, directory } = await placementFixture('host', 'path')
    const id = `support-mail-config-${randomUUID()}`
    try {
      const m = await create({ id, purpose: 'e2e', fixtureProfile: `support-mail-${mode}` })
      await configuration(m)
      assert.equal(m.sourceSettings['admin-console'].mode, 'path')
      assert.equal(m.exercisedSettings['admin-console'].mode, mode)
      assert.equal(m.consoleTopology, mode)
      assert.equal(m.topology, 'host')
      assert.equal(m.productAdminHost, true)
      assert.equal(Boolean(m.origins.console), mode === 'host')
      for (const name of ['api', 'worker']) {
        const env = m.model.services[name].environment
        assert.equal(env.NODE_ENV, 'development')
        assert.equal(env.EMAIL_PROVIDER, 'resend')
        assert.equal(env.RESEND_API_KEY, '<fake-e2e-provider-key>')
        assert.equal(env.AUTH_PUBLIC_SIGNUP_ENABLED, 'false')
        assert.equal(env.ORG_SELF_SERVICE_CREATION_ENABLED, 'false')
        assert.equal(env.AMCORE_SETUP_MAIL_CAPTURE_KEY, m.mailCaptureKey)
      }
      assert.equal(m.model.services['mail-capture'].ports, undefined)
      assert.equal(m.model.services['mail-capture'].volumes, undefined)
    } finally {
      await rm(directory(id), { recursive: true, force: true })
    }
  })
}

for (const staff of ['path', 'host'])
  test(`console summary E2E owns its internal fault source and loopback Grafana with staff ${staff}`, () =>
    checkSummary(staff))

async function checkSummary(staff) {
  const https = staff === 'host'
  const { create, configuration, directory } = await placementFixture(staff, 'path')
  const id = `summary-config-${randomUUID()}`
  try {
    const m = await create({ id, purpose: 'e2e', fixtureProfile: 'console-summary' })
    assert.equal(m.exercisedSettings['product-admin'].mode, staff)
    assert.equal(m.exercisedSettings['admin-console'].mode, 'path')
    assert.deepEqual(m.exercisedSettings.locales, m.sourceSettings.locales)
    if (https) {
      const closed = { mode: 'closed', reason: 'invitation only' }
      await writeFile(
        join(m.snapshot, 'packages/shared/src/config/product-access.json'),
        JSON.stringify({ signup: closed, organizationCreation: closed })
      )
    }
    await configuration(m)
    const placement = { staff, console: 'path', https }
    const extra = ['summary-source', 'summary-grafana']
    assertRenderedPlacement(m, m.model.services, m.sourceSettings, placement, extra)
    if (https)
      for (const service of ['api', 'worker']) {
        const env = m.model.services[service].environment
        assert.equal(env.AUTH_PUBLIC_SIGNUP_ENABLED, 'false')
        assert.equal(env.ORG_SELF_SERVICE_CREATION_ENABLED, 'false')
      }
    assert.equal(m.model.services.web.environment.API_URL, 'http://summary-source:8098')
    assert.equal(
      m.model.services.web.environment.ADMIN_CONSOLE_METRICS_GRAFANA_URL,
      `${m.origins.metrics}/d/console-summary/fixture`
    )
    assert.equal(m.origins.metrics, `http://127.0.0.1:${https ? m.ports.metrics : m.ports.tls}`)
    assert.equal(m.model.services['summary-source'].ports, undefined)
    const grafana = m.model.services['summary-grafana']
    assert.match(grafana.image, /grafana:13\.2\.1@sha256:/)
    assert.equal(grafana.ports[0].host_ip, '127.0.0.1')
    assert.equal(grafana.environment.GF_PLUGINS_PREINSTALL_DISABLED, 'true')
    const wrong = globalThis.structuredClone(m)
    wrong.origins.metrics = 'https://foreign.invalid'
    assert.throws(() => validateModel(wrong))
    for (const port of [{ published: m.ports.web }, { host_ip: '0.0.0.0' }]) {
      const changed = globalThis.structuredClone(m)
      Object.assign(changed.model.services['summary-grafana'].ports[0], port)
      assert.throws(() => validateModel(changed), /port mismatch|Non-loopback/)
    }
    if (https) {
      const changed = globalThis.structuredClone(m)
      changed.ports.metrics = m.ports.tls
      assert.throws(() => validateModel(changed), /Invalid managed ports/)
    }
    const exposed = globalThis.structuredClone(m)
    exposed.model.services['summary-source'].ports = grafana.ports
    assert.throws(() => validateModel(exposed), /summary endpoint/)
    const wrongApi = globalThis.structuredClone(m)
    wrongApi.model.services.web.environment.API_URL = 'http://foreign.invalid'
    assert.throws(() => validateModel(wrongApi))
    await assert.rejects(() =>
      create({
        id: `summary-preview-${randomUUID()}`,
        purpose: 'preview',
        fixtureProfile: 'console-summary',
      })
    )
  } finally {
    await rm(directory(id), { recursive: true, force: true })
  }
}

test('console summary rejects disabled Console and mocked runs', async () => {
  for (const mode of ['disabled', 'path']) {
    const { create } = await placementFixture('path', mode)
    const request = { id: 'invalid-summary', purpose: 'e2e', fixtureProfile: 'console-summary' }
    await assert.rejects(
      () => create({ ...request, mocked: mode === 'path' }),
      /Console summary fixture/
    )
  }
})

for (const [profile, fixture, topology, consoleMode, staffMode, provider, mail] of [
  ['product-admin-oauth-path', 'product-admin-oauth-path', undefined, 'host', 'path', 'mock', true],
  ['product-admin-oauth', 'product-admin-oauth', undefined, 'path', 'host', 'mock', false],
  [
    'product-admin-console-path',
    'product-admin-console-path',
    undefined,
    'path',
    'host',
    'mock',
    false,
  ],
  [
    'product-admin-three-host',
    'product-admin-three-host',
    undefined,
    'host',
    'host',
    'mock',
    false,
  ],
  ['host', undefined, 'host', 'host', 'path', 'mock', false],
  ['access', 'organization-access', undefined, undefined, undefined, 'mock', true],
  ['setup-cli', 'organization-setup', undefined, undefined, undefined, 'mock', true],
  ['setup-console', 'organization-setup', 'host', 'host', 'path', 'mock', true],
  ['staff-invitation', 'product-admin-closed-signup', undefined, 'path', 'host', 'mock', true],
  ['support-mail-path', 'support-mail-path', undefined, 'path', 'host', 'resend', true],
  ['support-mail-host', 'support-mail-host', undefined, 'host', 'host', 'resend', true],
  [
    'organization-provisioning',
    'organization-provisioning',
    undefined,
    undefined,
    undefined,
    'resend',
    true,
  ],
]) {
  test(`${profile} resolved readiness and single-stack resource closure survive conflicts`, async () => {
    const source = staffMode
      ? await placementFixture(staffMode, consoleMode)
      : { create, configuration, directory, root }
    const settings = await sourceSettings(source.root)
    const placement = expectedPlacement(settings)
    const id = `staff-readiness-${randomUUID()}`
    const before = process.env.HEALTH_DISK_THRESHOLD_PERCENT
    process.env.HEALTH_DISK_THRESHOLD_PERCENT = '0.4'
    try {
      const m = await source.create({ id, purpose: 'e2e', topology, fixtureProfile: fixture })
      const base = join(m.snapshot, 'docker-compose.yml')
      const composeSource = await readFile(base, 'utf8')
      assert.ok(composeSource.includes('${HEALTH_DISK_THRESHOLD_PERCENT:-0.9}'))
      await writeFile(
        base,
        composeSource.replaceAll(
          '${HEALTH_DISK_THRESHOLD_PERCENT:-0.9}',
          '${HEALTH_DISK_THRESHOLD_PERCENT:-0.3}'
        )
      )
      await source.configuration(m)
      const rendered = JSON.parse(
        execFileSync(
          'docker',
          ['--host', m.engine.endpoint, ...composeArguments(m), 'config', '--format', 'json'],
          { encoding: 'utf8', timeout: 10000 }
        )
      )
      assertRenderedPlacement(
        m,
        rendered.services,
        settings,
        placement,
        mail ? ['mail-capture'] : []
      )
      for (const [name, target] of Object.entries({
        api: undefined,
        worker: undefined,
        web: undefined,
        seed: 'build',
        migrate: 'migrator',
      })) {
        assert.equal(rendered.services[name].build.target, target)
        assert.equal(rendered.services[name].build.context, m.snapshot)
      }
      for (const app of ['api', 'web']) {
        const dockerfile = await readFile(join(m.snapshot, `apps/${app}/Dockerfile`), 'utf8')
        assert.match(dockerfile.match(/^FROM .+$/gm).at(-1), / AS runner$/)
      }
      for (const name of ['api', 'worker']) {
        assert.equal(rendered.services[name].environment.HEALTH_DISK_THRESHOLD_PERCENT, '0.9')
        assert.equal(rendered.services[name].environment.EMAIL_PROVIDER, provider)
        if (fixture === 'organization-access') {
          for (const [key, expected] of Object.entries({
            AUTH_PUBLIC_SIGNUP_ENABLED: 'true',
            ORG_SELF_SERVICE_CREATION_ENABLED: 'false',
          })) {
            assert.equal(rendered.services[name].environment[key], expected)
            const wrong = globalThis.structuredClone(m)
            wrong.model.services[name].environment[key] = expected === 'true' ? 'false' : 'true'
            assert.throws(() => validateModel(wrong), /Setup fixture policy/)
          }
        }
        for (const value of [undefined, '0.75']) {
          const changed = globalThis.structuredClone(m)
          if (value === undefined)
            delete changed.model.services[name].environment.HEALTH_DISK_THRESHOLD_PERCENT
          else changed.model.services[name].environment.HEALTH_DISK_THRESHOLD_PERCENT = value
          assert.throws(() => validateModel(changed), /Managed disk readiness/)
        }
      }
      assert.equal(
        rendered.services.api.environment.NODE_OPTIONS,
        fixture?.includes('oauth') ? '--import=/app/fixtures/apple-oidc.mjs' : undefined
      )
      assert.equal(rendered.services.worker.environment.NODE_OPTIONS, undefined)
      const staff = JSON.parse(
        await readFile(join(m.snapshot, 'packages/shared/src/config/product-admin.json'), 'utf8')
      )
      const console = JSON.parse(
        await readFile(join(m.snapshot, 'packages/shared/src/config/admin-console.json'), 'utf8')
      )
      assert.equal(staff.mode, placement.staff)
      assert.equal(console.mode, placement.console)
      assertCollectorPolicy(m, mail)
    } finally {
      if (before === undefined) delete process.env.HEALTH_DISK_THRESHOLD_PERCENT
      else process.env.HEALTH_DISK_THRESHOLD_PERCENT = before
      await rm(source.directory(id), { recursive: true, force: true })
    }
  })
}

test('only the standard managed Watch pair shares the API type checker', () => {
  const build = { context: '.', dockerfile: 'apps/api/Dockerfile' }
  const api = { build, volumes: ['local_storage:/app/uploads', 'geoip_data:/data/geoip:ro'] }
  const worker = { build, volumes: ['local_storage:/app/uploads', 'geoip_data:/data/geoip'] }
  const services = { api, worker }
  const compilerOptions = { builder: { type: 'swc' }, typeCheck: true }
  const nest = { compilerOptions }
  assert.equal(sharesWatchTypeCheck(true, services, nest), true)
  assert.equal(sharesWatchTypeCheck(false, services, nest), false)
  assert.equal(sharesWatchTypeCheck(true, services, { ...nest, monorepo: true }), false)
  assert.equal(
    sharesWatchTypeCheck(true, services, {
      compilerOptions: { ...compilerOptions, plugins: ['@nestjs/swagger'] },
    }),
    false
  )
  assert.equal(
    sharesWatchTypeCheck(
      true,
      {
        api,
        worker: {
          ...worker,
          command: ['node', 'custom-worker.js'],
        },
      },
      nest
    ),
    false
  )
  assert.equal(
    sharesWatchTypeCheck(
      true,
      {
        api: {
          ...api,
          entrypoint: ['custom-entrypoint'],
        },
        worker,
      },
      nest
    ),
    false
  )
  assert.equal(
    sharesWatchTypeCheck(
      true,
      {
        api,
        worker: {
          ...worker,
          volumes: [...worker.volumes, './alternate-source:/app/apps/api'],
        },
      },
      nest
    ),
    false
  )
})

test('preview Watch uses checkout inputs and preserves MFA replacements', async (t) => {
  try {
    await engine({ watch: true })
  } catch (error) {
    if (!error.message.startsWith('Auto-update requires Docker Compose')) throw error
    t.skip(error.message)
    return
  }
  const id = `watch-model-${randomUUID()}`
  try {
    const settings = await sourceSettings(root)
    const placement = expectedPlacement(settings)
    const stand = await create({ id, purpose: 'preview', fixtureProfile: 'account-mfa-ui' })
    stand.watchExpected = true
    await configuration(stand)
    assertRenderedPlacement(stand, stand.model.services, settings, placement)
    for (const [service, spec] of Object.entries(stand.model.services)) {
      assert.equal(spec.environment?.OPENAI_API_KEY, undefined)
      assert.equal(
        spec.environment?.AMCORE_STAND_UUID,
        ['api', 'worker'].includes(service) ? stand.uuid : undefined
      )
      if (service === 'worker') assert.match(spec.tmpfs[0], /^\/run\/amcore-openai:/)
      else assert.equal(spec.tmpfs, undefined)
    }
    for (const name of ['web', 'api', 'worker']) {
      const service = stand.model.services[name]
      assert.equal(service.build.target, 'development')
      assert.equal(service.build.context, stand.snapshot)
      const rules = service.develop.watch
      assert.equal(rules.length, name === 'web' ? 4 : 2)
      for (const rule of rules) assert.ok(rule.path.startsWith(`${stand.worktree}/`))
      const shared = rules.find((rule) => rule.target === '/app/packages/shared/src')
      assert.equal(shared.action, 'sync+restart')
      assert.ok(shared.ignore.includes('config/locales.json'))
    }
    const web = stand.model.services.web.develop.watch[0]
    assert.ok(web.ignore.includes('_app/account-security/ui/client.tsx'))
    assert.ok(web.ignore.includes('_app/account-security/ui/preview-adapter.ts'))
    assert.equal(stand.model.services.migrate.develop, undefined)
    assert.equal(stand.model.services.seed.develop, undefined)
    stand.model.services.web.develop.watch[0].path = stand.snapshot
    assert.throws(() => validateModel(stand), /Unexpected Watch configuration/)
  } finally {
    await rm(directory(id), { recursive: true, force: true })
  }
})

test('product Watch protects the snapshot transport and isolates the preview flag', async (t) => {
  const id = `product-watch-${randomUUID()}`
  t.after(() => rm(directory(id), { recursive: true, force: true }))
  const productStand = { use: 'preview', capture: true, web: true, snapshotOnly: false }
  const m = await create({
    id,
    purpose: 'preview',
    fixtureProfile: 'orders',
    productStand,
    settingsPolicy: 'preserve',
  })
  m.watchExpected = true
  await configuration(m)
  const { services } = m.model
  assertRenderedPlacement(m, services, m.sourceSettings, expectedPlacement(m.sourceSettings), [
    'mail-capture',
  ])
  for (const [name, service] of Object.entries(services)) {
    assert.equal(service.environment?.AMCORE_PRODUCT_PREVIEW, name === 'web' ? '1' : undefined)
    if (!['api', 'worker'].includes(name)) continue
    const source = service.develop.watch.find((rule) => rule.target === '/app/apps/api/src')
    assert.ok(source.ignore.includes('infrastructure/email/providers/mock.provider.ts'))
    assert.equal(service.environment.EMAIL_PROVIDER, 'mock')
    assert.equal(service.environment.AUTH_PUBLIC_SIGNUP_ENABLED, 'false')
    assert.equal(service.environment.ORG_SELF_SERVICE_CREATION_ENABLED, 'false')
    service.environment.AMCORE_PRODUCT_PREVIEW = '1'
    assert.throws(() => validateModel(m), /preview flag/)
    delete service.environment.AMCORE_PRODUCT_PREVIEW
  }
  m.productStand.use = 'local'
  assert.throws(() => validateModel(m), /preview flag/)
})

test('mobile preview renders stable HTTPS origins without publishing Docker ports to Wi-Fi', async () => {
  const { create, configuration, directory } = await placementFixture('host', 'host')
  const id = `mobile-config-${randomUUID()}`
  try {
    const m = await create({
      id,
      purpose: 'preview',
      topology: 'host',
      fixtureProfile: 'product-admin-three-host',
      settingsPolicy: 'variant',
      mobileNames: true,
    })
    await configuration(m)
    assert.match(m.origins.product, /^https:\/\/app-[a-f0-9]{16}\.local:\d+$/)
    assert.equal(
      m.origins.staff,
      m.origins.product.replace(
        'https://',
        `https://${panelHostnameLabel(m.sourceSettings['product-admin'].alias)}.`
      )
    )
    assert.equal(
      m.origins.console,
      m.origins.product.replace(
        'https://',
        `https://${panelHostnameLabel(m.sourceSettings['admin-console'].alias)}.`
      )
    )
    assert.equal(m.model.services.caddy.ports[0].host_ip, '127.0.0.1')
    assert.equal(m.model.services.web.environment.FRONTEND_URL, m.origins.product)
    assert.deepEqual(m.model.services.web.environment.AMCORE_PREVIEW_DEV_HOSTS.split(','), [
      m.hostnames.product,
      m.hostnames.console,
      m.hostnames.staff,
    ])
    const changed = globalThis.structuredClone(m)
    changed.hostnames.product = 'foreign.local'
    assert.throws(() => validateModel(changed), /Foreign stand hostname/)
  } finally {
    await rm(directory(id), { recursive: true, force: true })
  }
})

test('explicit path refuses a product administration host before creating a stand', async () => {
  const { create, directory } = await placementFixture('host', 'path')
  const id = `staff-transport-${randomUUID()}`
  try {
    await assert.rejects(
      () => create({ id, purpose: 'e2e', fixtureProfile: 'organization-access' }),
      /requires the ready panel on the product site/
    )
    await assert.rejects(
      () => create({ id, purpose: 'e2e', topology: 'path' }),
      /Staff rehearsal requires HTTPS transport/
    )
    await assert.rejects(() => readFile(join(directory(id), 'manifest.json')), { code: 'ENOENT' })
  } finally {
    await rm(directory(id), { recursive: true, force: true })
  }
})
