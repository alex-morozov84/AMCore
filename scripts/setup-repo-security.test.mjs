import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const source = new URL('../', import.meta.url)
const readJson = (path) => JSON.parse(readFileSync(new URL(path, source), 'utf8'))
const main = readJson('.github/rulesets/main.json')
const tags = readJson('.github/rulesets/tags-release.json')
const downstream = '- **Mode:** `downstream-product`\n- **Workflow mode:** `strict`\n'

function fixture(t, context = '- **Mode:** `upstream-starter`\n') {
  const root = mkdtempSync(join(tmpdir(), 'amcore-security-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const dir of ['scripts', '.github/rulesets', 'bin', 'temp'])
    mkdirSync(join(root, dir), { recursive: true })
  for (const path of [
    'scripts/setup-repo-security.sh',
    '.github/rulesets/main.json',
    '.github/rulesets/tags-release.json',
  ]) {
    copyFileSync(new URL(path, source), join(root, path))
  }
  if (context !== null) writeFileSync(join(root, 'PROJECT_CONTEXT.md'), context)
  const log = join(root, 'calls.jsonl')
  writeFileSync(
    join(root, 'bin/gh'),
    `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const input = args.includes('--input') ? args[args.indexOf('--input') + 1] : null;
const payload = input ? JSON.parse(fs.readFileSync(input === '-' ? 0 : input, 'utf8')) : null;
fs.appendFileSync(process.env.MOCK_LOG, JSON.stringify({args,input,payload}) + '\\n');
if (args[0] === 'auth') process.exit(0);
if (args[0] === 'repo') { console.log(JSON.stringify({nameWithOwner:'example/product'})); process.exit(0); }
if (args.includes(process.env.MOCK_FAIL)) process.exit(1);
if (args.includes('repos/example/product/rulesets') && !args.includes('--method')) {
  console.log(process.env.MOCK_EXISTING ? JSON.stringify([
    {id:11, name:'Protect main', source_type:'Repository'},
    {id:12, name:'Protect release tags', source_type:'Repository'}
  ]) : '[]');
} else if (args.includes('repos/example/product') && !args.includes('--method')) {
  console.log(JSON.stringify({ visibility: process.env.MOCK_PRIVATE ? 'private' : 'public' }));
} else if (args.includes('repos/example/product/rules/branches/main')) {
  const calls = fs.readFileSync(process.env.MOCK_LOG, 'utf8').trim().split('\\n').map(JSON.parse);
  const applied = calls.findLast(call => call.payload?.name === 'Protect main');
  console.log(JSON.stringify(process.env.MOCK_INEFFECTIVE ? [] : applied.payload.rules));
} else if (args.includes('repos/example/product/rulesets/11') && !args.includes('--method')) {
  const policy = JSON.parse(fs.readFileSync('.github/rulesets/main.json'));
  if (process.env.MOCK_DISABLED) policy.enforcement = 'disabled';
  if (process.env.MOCK_WRONG_SCOPE) policy.conditions.ref_name.include = ['refs/heads/other'];
  if (process.env.MOCK_CUSTOM_RULE) {
    policy.bypass_actors = [{ actor_id: 8, actor_type: 'Team', bypass_mode: 'always' }];
    const checks = policy.rules.find(rule => rule.type === 'required_status_checks').parameters.required_status_checks;
    checks.push({ context: 'Owner check', integration_id: 43 });
    checks.find(check => check.context === 'Lint').integration_id = 29;
    if (process.env.MOCK_WRONG_PUBLISHER) checks.find(check => check.context === 'CI required').integration_id = 99;
  }
  console.log(JSON.stringify(policy));
} else if (args.includes('repos/example/product/rulesets/12') && !args.includes('--method')) {
  console.log(fs.readFileSync('.github/rulesets/tags-release.json', 'utf8'));
} else console.log('{}');
`,
    { mode: 0o755 }
  )
  const run = (args = [], extra = {}) => {
    writeFileSync(log, '')
    const result = spawnSync('bash', ['scripts/setup-repo-security.sh', ...args], {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${join(root, 'bin')}:${process.env.PATH}`,
        TMPDIR: join(root, 'temp'),
        MOCK_LOG: log,
        ...extra,
      },
    })
    const calls = readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))
    return { ...result, calls }
  }
  return { root, run }
}

function assertProfile(result, allowMerge) {
  assert.equal(result.status, 0, result.stderr)
  const patch = result.calls.find((call) => call.args.includes('PATCH')).payload
  assert.deepEqual(patch, {
    allow_squash_merge: true,
    allow_merge_commit: allowMerge,
    allow_rebase_merge: false,
    delete_branch_on_merge: true,
    security_and_analysis: {
      secret_scanning: { status: 'enabled' },
      secret_scanning_push_protection: { status: 'enabled' },
    },
  })
  const payloads = result.calls.filter((call) => call.payload?.rules).map((call) => call.payload)
  const expected = readJson('.github/rulesets/main.json')
  if (allowMerge) {
    expected.rules = expected.rules.filter((rule) => rule.type !== 'required_linear_history')
    expected.rules.find((rule) => rule.type === 'pull_request').parameters.allowed_merge_methods = [
      'squash',
      'merge',
    ]
  }
  assert.deepEqual(
    payloads.map(({ bypass_actors: actors, ...policy }) =>
      actors == null ? policy : { ...policy, bypass_actors: actors }
    ),
    [expected, tags]
  )
  for (const call of result.calls.filter((call) => call.input && call.input !== '-')) {
    if (allowMerge && call.payload.name === main.name) assert.equal(existsSync(call.input), false)
  }
}

test('default upstream profile stays squash-only with unrelated security fields intact', (t) => {
  assertProfile(fixture(t).run(), false)
})

test('downstream opt-in derives merge profile without changing source rules; reruns preserve it', (t) => {
  const f = fixture(t, downstream)
  assertProfile(f.run(['--fork-updates']), true)
  assertProfile(f.run(['--fork-updates'], { MOCK_EXISTING: '1' }), true)
  assert.deepEqual(
    JSON.parse(readFileSync(join(f.root, '.github/rulesets/main.json'), 'utf8')),
    main
  )
})

test('unflagged strict and flexible/custom settings cause no remote calls', (t) => {
  const strict = fixture(t, downstream).run()
  assert.equal(strict.status, 1)
  assert.match(strict.stderr, /must use --fork-updates/)
  assert.deepEqual(strict.calls, [])
  for (const mode of ['flexible', 'custom']) {
    const product = fixture(t, downstream.replace('`strict`', `\`${mode}\``))
    for (const args of [[], ['--fork-updates']]) {
      const result = product.run(args)
      assert.equal(result.status, 0, result.stderr)
      assert.match(result.stdout, /settings unchanged/)
      assert.deepEqual(result.calls, [])
    }
  }
})

test('strict reconciliation preserves owner bypass actors and extra checks', (t) => {
  const result = fixture(t, downstream).run(['--fork-updates'], {
    MOCK_EXISTING: '1',
    MOCK_CUSTOM_RULE: '1',
  })
  assert.equal(result.status, 0, result.stderr)
  const updated = result.calls.find(
    (call) => call.args.includes('PUT') && call.args.includes('repos/example/product/rulesets/11')
  ).payload
  assert.equal(updated.bypass_actors[0].actor_id, 8)
  assert.ok(
    updated.rules
      .find((rule) => rule.type === 'required_status_checks')
      .parameters.required_status_checks.some((check) => check.context === 'Owner check')
  )
  const checks = updated.rules.find((rule) => rule.type === 'required_status_checks').parameters
    .required_status_checks
  assert.equal(checks.find((check) => check.context === 'Lint').integration_id, 29)
  assert.equal(checks.find((check) => check.context === 'Owner check').integration_id, 43)
  assert.ok(!updated.rules.some((rule) => rule.type === 'required_linear_history'))
})

test('refuses conflicting live strict settings before any mutation', (t) => {
  const f = fixture(t, downstream)
  for (const conflict of ['MOCK_DISABLED', 'MOCK_WRONG_SCOPE', 'MOCK_WRONG_PUBLISHER']) {
    const result = f.run(['--fork-updates'], {
      MOCK_EXISTING: '1',
      MOCK_CUSTOM_RULE: '1',
      [conflict]: '1',
    })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /inactive or differently scoped|Conflicting check publisher/)
    assert.ok(result.calls.every((call) => !call.args.includes('--method')))
  }
  const result = f.run(['--fork-updates'], { MOCK_INEFFECTIVE: '1' })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /not effective on main/)
})

test('private strict setup adds only core checks and preserves existing optional checks', (t) => {
  const f = fixture(t, downstream)
  const initial = f.run(['--fork-updates'], { MOCK_PRIVATE: '1' })
  assert.equal(initial.status, 0, initial.stderr)
  const patch = initial.calls.find((call) => call.args.includes('PATCH')).payload
  assert.equal(patch.delete_branch_on_merge, true)
  assert.equal(patch.security_and_analysis, undefined)
  const checks = (result) =>
    result.calls
      .find((call) => call.payload?.name === main.name)
      .payload.rules.find((rule) => rule.type === 'required_status_checks')
      .parameters.required_status_checks.map(({ context }) => context)
  assert.ok(checks(initial).includes('CI required'))
  assert.ok(!checks(initial).includes('Analyze'))
  assert.ok(!checks(initial).includes('Dependency review'))
  const repeated = f.run(['--fork-updates'], { MOCK_PRIVATE: '1', MOCK_EXISTING: '1' })
  assert.equal(repeated.status, 0, repeated.stderr)
  assert.ok(checks(repeated).includes('Analyze'))
  assert.ok(checks(repeated).includes('Dependency review'))
})

test('bad flags and ambiguous/non-product contexts refuse before any gh call', (t) => {
  for (const args of [
    ['--unknown'],
    ['--fork-updates=yes'],
    ['--fork-updates', '--fork-updates'],
  ]) {
    const result = fixture(t, downstream).run(args)
    assert.equal(result.status, 1)
    assert.deepEqual(result.calls, [])
  }
  for (const context of [
    null,
    '',
    '- **Mode:** `upstream-starter`\n',
    downstream + downstream,
    '- **Mode:** downstream-product\n',
  ]) {
    const result = fixture(t, context).run(['--fork-updates'])
    assert.equal(result.status, 1)
    assert.deepEqual(result.calls, [])
  }
})

test('API failure is not silently downgraded and the temporary ruleset is removed', (t) => {
  const f = fixture(t, downstream)
  const result = f.run(['--fork-updates'], { MOCK_FAIL: 'repos/example/product/rulesets' })
  assert.equal(result.status, 1)
  assert.equal(result.calls.filter((call) => call.args.includes('PATCH')).length, 0)
  const files = spawnSync('ls', ['-A', join(f.root, 'temp')], { encoding: 'utf8' })
  assert.equal(files.stdout, '')
})
