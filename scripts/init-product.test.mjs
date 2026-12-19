import { test, describe, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createFixtureRepo, readFixtureFile, git } from './lib/test-fixture.mjs'
import { printProductSummary } from './lib/product-summary.mjs'
import { createWorkingTreeCopy } from './lib/working-tree-fixture.mjs'

const INIT_PRODUCT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'init-product.mjs')

const BASE_FLAGS = [
  '--yes',
  "--product-name=Bob's App",
  '--description-en=A new tagline.',
  '--purpose=Ship Acme things.',
  '--upstream-sync-policy=Rebase onto upstream/main quarterly.',
  '--workflow-mode=flexible',
  '--theme-mode=dark',
]

function runInitProduct(root, args) {
  return spawnSync('node', [INIT_PRODUCT, ...args], {
    encoding: 'utf8',
    env: { ...process.env, NODE_ENV: 'test', AMCORE_INIT_ROOT: root, AMCORE_INIT_SKIP_VERIFY: '1' },
  })
}

function commit(root, message) {
  git(root, ['add', '-A'])
  git(root, [
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@example.com',
    'commit',
    '-m',
    message,
    '--quiet',
  ])
}

let fixture

afterEach(() => {
  fixture?.cleanup()
  fixture = undefined
})

describe('init-product (end-to-end against a disposable fixture)', () => {
  test('only interactive summaries offer the local agent guide, once in either language', (t) => {
    const root = path.resolve(path.dirname(INIT_PRODUCT), '..')
    const log = t.mock.method(console, 'log', () => {})
    for (const language of ['en', 'ru']) {
      const offer = language === 'ru' ? /Свои инструкции/ : /Using your own agent instructions/
      for (const interactive of [false, true]) {
        log.mock.resetCalls()
        printProductSummary(
          root,
          { language, interactive, locales: 'en', defaultLocale: 'en' },
          { displaySteps: [] }
        )
        const lines = log.mock.calls.map((call) => call.arguments.join(' '))
        const hints = lines.filter((line) => line.includes('docs/amcore.md'))
        assert.equal(hints.length, interactive ? 1 : 0)
        if (interactive) assert.match(hints[0], offer)
      }
    }
  })

  test('--dry-run writes nothing and prints a unified diff', () => {
    fixture = createFixtureRepo()
    const before = readFixtureFile(fixture.root, 'PROJECT_CONTEXT.md')

    const result = runInitProduct(fixture.root, ['--dry-run', ...BASE_FLAGS])

    assert.equal(result.status, 0, result.stderr)
    assert.doesNotMatch(result.stdout, /docs\/amcore[.]md/)
    assert.match(result.stdout, /--dry-run: no files were written/)
    assert.doesNotMatch(result.stdout, /adoption[.]md#choose-a-recipe/)
    assert.match(result.stdout, /^\s*--- .*PROJECT_CONTEXT\.md$/m)
    assert.match(result.stdout, /^\s*-- \*\*Product:\*\* AMCore$/m)
    assert.match(result.stdout, /^\s*\+- \*\*Product:\*\* Bob's App$/m)
    assert.equal(readFixtureFile(fixture.root, 'PROJECT_CONTEXT.md'), before)
    assert.equal(git(fixture.root, ['status', '--porcelain']).trim(), '')
  })

  test('apply updates every target file, correctly escaping a value containing an apostrophe', () => {
    fixture = createFixtureRepo()

    const result = runInitProduct(fixture.root, BASE_FLAGS)
    assert.equal(result.status, 0, result.stderr)

    assert.doesNotMatch(result.stdout, /adoption[.]md#set-up-and-verify-team-access/)
    const context = readFixtureFile(fixture.root, 'PROJECT_CONTEXT.md')
    assert.match(context, /- \*\*Mode:\*\* `downstream-product`/)
    assert.match(
      context,
      /- \*\*Product:\*\* Bob's App$/m,
      'markdown field keeps the apostrophe literally'
    )
    assert.match(context, /- \*\*Upstream sync policy:\*\* Rebase onto upstream\/main quarterly\./)
    assert.match(context, /- \*\*Workflow mode:\*\* `flexible`/)

    const manifest = readFixtureFile(fixture.root, 'apps/web/src/app/manifest.ts')
    assert.match(
      manifest,
      /name: 'Bob\\'s App',/,
      'TS literal escapes the apostrophe, producing valid syntax'
    )
    assert.match(manifest, /short_name: 'Bob\\'s App',/)
    assert.match(manifest, /description: 'A new tagline\.',/)

    const theme = readFixtureFile(fixture.root, 'apps/web/src/shared/lib/theme.ts')
    assert.match(theme, /DEFAULT_THEME_SETTING: ThemeSetting = 'dark'/)

    const en = JSON.parse(readFixtureFile(fixture.root, 'apps/web/messages/en.json'))
    assert.equal(en.meta.title, "Bob's App")
    assert.equal(en.meta.description, 'A new tagline.')

    const ru = JSON.parse(readFixtureFile(fixture.root, 'apps/web/messages/ru.json'))
    assert.equal(ru.meta.title, "Bob's App")
    assert.equal(
      ru.meta.description,
      'Стартовый шаблон.',
      'ru description must not be silently overwritten'
    )
  })

  test('locale-specific flags retain disabled metadata through dry-run and apply', () => {
    fixture = createWorkingTreeCopy()
    git(fixture.root, ['init', '--quiet'])
    commit(fixture.root, 'capture starter fixture')
    const setup = runInitProduct(fixture.root, [
      ...BASE_FLAGS,
      '--name-en=English product',
      '--name-ru=Russian product',
      '--description-ru=Russian description',
      '--default-locale=ru',
    ])
    assert.equal(setup.status, 0, setup.stderr)
    const russian = readFixtureFile(fixture.root, 'apps/web/messages/ru.json')
    assert.equal(JSON.parse(russian).meta.description, 'Russian description')
    assert.equal(
      JSON.parse(readFixtureFile(fixture.root, 'package.json')).description,
      'Russian description'
    )
    commit(fixture.root, 'setup bilingual product')
    const flags = [
      '--yes',
      '--locales=en',
      '--default-locale=en',
      '--description-en=Updated English',
    ]
    const preview = runInitProduct(fixture.root, ['--dry-run', ...flags])
    assert.equal(preview.status, 0, preview.stderr)
    assert.equal(git(fixture.root, ['status', '--porcelain']).trim(), '')
    const apply = runInitProduct(fixture.root, flags)
    assert.equal(apply.status, 0, apply.stderr)
    assert.equal(readFixtureFile(fixture.root, 'apps/web/messages/ru.json'), russian)
    assert.equal(
      JSON.parse(readFixtureFile(fixture.root, 'package.json')).description,
      'Updated English'
    )
  })

  test('re-running with the same answers is a safe no-op', () => {
    fixture = createFixtureRepo()

    const first = runInitProduct(fixture.root, BASE_FLAGS)
    assert.equal(first.status, 0, first.stderr)
    commit(fixture.root, 'apply brand')
    const contextAfterFirst = readFixtureFile(fixture.root, 'PROJECT_CONTEXT.md')

    const second = runInitProduct(fixture.root, BASE_FLAGS)
    assert.equal(second.status, 0, second.stderr)
    assert.match(second.stdout, /Nothing to do — every value already matches\./)
    assert.equal(
      readFixtureFile(fixture.root, 'PROJECT_CONTEXT.md'),
      contextAfterFirst,
      'no duplicated fields on re-run'
    )
    assert.equal(
      git(fixture.root, ['status', '--porcelain']).trim(),
      '',
      'second run wrote nothing new'
    )
  })

  test('re-running with a changed answer only updates that field', () => {
    fixture = createFixtureRepo()
    runInitProduct(fixture.root, BASE_FLAGS)
    commit(fixture.root, 'apply brand')

    const second = runInitProduct(fixture.root, ['--yes', '--product-name=Acme'])
    assert.equal(second.status, 0, second.stderr)

    const context = readFixtureFile(fixture.root, 'PROJECT_CONTEXT.md')
    assert.match(context, /- \*\*Product:\*\* Acme/)
    assert.match(
      context,
      /- \*\*Workflow mode:\*\* `flexible`/,
      'fields not answered this run are untouched'
    )
  })
})
