import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { createFixtureRepo, git, readFixtureFile } from './lib/test-fixture.mjs'
import { askUiDesign, readUiDesign } from './lib/ui-design.mjs'

function setup(t) {
  const { root, cleanup } = createFixtureRepo()
  t.after(cleanup)
  const run = (...args) =>
    spawnSync(
      process.execPath,
      [join(import.meta.dirname, 'init-product.mjs'), '--non-interactive', ...args],
      {
        env: {
          ...process.env,
          NODE_ENV: 'test',
          AMCORE_INIT_ROOT: root,
          AMCORE_INIT_SKIP_VERIFY: '1',
        },
        encoding: 'utf8',
      }
    )
  const commit = () => {
    git(root, ['add', '-A'])
    git(root, [
      '-c',
      'user.name=test',
      '-c',
      'user.email=test@example.test',
      'commit',
      '--allow-empty',
      '-qm',
      'fixture',
    ])
  }
  const apply = (...args) => {
    const result = run('--yes', ...args)
    assert.equal(result.status, 0, result.stderr)
    commit()
    return result.stdout
  }
  const context = () => readFixtureFile(root, 'PROJECT_CONTEXT.md')
  const replace = (text) => writeFileSync(join(root, 'PROJECT_CONTEXT.md'), text)
  return { root, run, apply, context, replace, commit }
}

for (const mode of ['amcore', 'impeccable', 'defer']) {
  test(`fresh product keeps ${mode} through an unrelated update`, (t) => {
    const { apply, context } = setup(t)
    const output = apply('--product-name', 'Demo', '--ui-design', mode)
    assert.match(output, /UI design/)
    assert.equal(
      readUiDesign(context(), (en) => en),
      mode
    )
    if (mode === 'defer') assert.doesNotMatch(context(), /UI design/)
    else
      assert.ok(context().includes('- **Team process:** amcore\n- **UI design:** ' + mode + '\n'))
    apply('--purpose', 'Fictional team')
    assert.equal(
      readUiDesign(context(), (en) => en),
      mode
    )
  })
}

test('existing product changes just the decision, including explicit removal', (t) => {
  const { run, apply, context } = setup(t)
  apply('--product-name', 'Demo')
  const original = context()
  assert.doesNotMatch(original, /UI design/)
  const preview = run('--dry-run', '--ui-design', 'impeccable', '--setup-language', 'ru')
  assert.equal(preview.status, 0, preview.stderr)
  assert.match(preview.stdout, /AMCore с Impeccable. Установка отдельно/)
  assert.equal(context(), original)
  apply('--ui-design', 'impeccable')
  assert.match(context(), /UI design:\*\* impeccable/)
  apply('--ui-design', 'amcore')
  assert.match(context(), /UI design:\*\* amcore/)
  const summary = apply('--ui-design', 'defer')
  assert.match(summary, /Decide when designing/)
  assert.equal(context(), original)
})

test('legacy context needs no team field to select a design process', (t) => {
  const { replace, context, run } = setup(t)
  replace(context().replace('upstream-starter', 'downstream-product'))
  const preview = run('--dry-run', '--ui-design', 'amcore')
  assert.equal(preview.status, 0, preview.stderr)
  assert.match(preview.stdout, /Standard AMCore/)
  assert.doesNotMatch(context(), /UI design/)
})

test('invalid or ambiguous stored decisions fail even when the flag is omitted', (t) => {
  const { replace, context, run } = setup(t)
  const base = context()
  for (const tail of ['', ' other', ' defer', ' amcore\n- **UI design:** impeccable']) {
    const malformed = base + '\n- **UI design:**' + tail + '\n'
    replace(malformed)
    const result = run('--dry-run', '--product-name', 'Demo')
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /Check UI design/)
    assert.equal(context(), malformed)
  }
  replace(base)
  const invalid = run('--dry-run', '--product-name', 'Demo', '--ui-design', 'other')
  assert.notEqual(invalid.status, 0)
  assert.match(invalid.stderr, /--ui-design/)
})

test('a malformed design field blocks unrelated writes in a product', (t) => {
  const { root, run, apply, context, replace, commit } = setup(t)
  apply('--product-name', 'Demo')
  const base = context()
  for (const fields of [
    '- **UI design:** impeccable\n-\t**UI design:** amcore',
    '+\t**UI design:** impeccable',
    ' \t* \t **UI design:** impeccable\n- **UI design:** amcore',
  ]) {
    replace(base + '\n' + fields + '\n')
    commit()
    const result = run('--yes', '--purpose', 'Should not be saved')
    assert.equal(result.status, 1)
    assert.match(result.stderr, /Check UI design/)
    assert.equal(git(root, ['status', '--porcelain']), '')
  }
})

test('interactive choices preserve the existing mode and explain the commitment', () => {
  for (const language of ['en', 'ru']) {
    const tr = (en, ru) => (language === 'en' ? en : ru)
    for (const mode of ['defer', 'amcore', 'impeccable']) {
      const text = mode === 'defer' ? '' : '- **UI design:** ' + mode
      const messages = []
      const initial = askUiDesign(text, {
        tr,
        note: (...labels) => messages.push(tr(...labels)),
        select: (key, title, options, selected) => {
          assert.equal(key, 'uiDesign')
          assert.equal(options.length, 3)
          assert.match(title, /design screens|проектировать экраны/)
          return selected
        },
      })
      assert.equal(initial, mode)
      assert.match(
        messages[0],
        language === 'en' ? /required.*separate permission/ : /обязательными.*отдельного разрешения/
      )
    }
  }
})
