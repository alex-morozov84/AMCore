# Verify a fork update

Follow [the update sequence](updating-a-fork.md#update-to-a-selected-release). Review incoming scripts first.
Use Node 24, each checkout’s pinned pnpm and a private shell without CI variables, live credentials or database URLs.
Keep the [comparison directories and Git IDs](updating-a-fork.md#check-for-losses-during-an-update) until done.

1. Immediately after each frozen install in G and C, run `node scripts/api-e2e-ci.mjs --check-install` there.
   Require exit 0 before separate preparation, builds, discovery or Docker. The install itself may run hooks.
   Use the original tools in A. Older releases may lack this option.
2. The check compares the installed lock text with the root file or its final application document.
   It checks tool versions and resolves Jest and Express. It cannot certify every package or validate the manager document.
3. If installation succeeded but the locks differ, compare both parents’ manifests with importers, packages and snapshots.
   Review the manager document separately. A merge can leave unused entries. Reinstalling the same lock may reproduce the mismatch. Never copy the installed lock over the root file.
   Correct the merge with pinned pnpm, review and stage the result. Refresh R and affected copies, install and check again.
   For generated files or a stale receipt, [repair preparation](local-stands.md#resolve-api-e2e-preparation-errors).

## Keep a focused API result

Keep the original P and U. During a pending merge HEAD still names P.
If a hook fails, fix the cause and refresh the staged tree R before retrying.
After a successful commit require a clean checkout and exactly `P U` from `git show -s --format=%P HEAD`.
Compare `git rev-parse 'HEAD^{tree}'` with the saved R. If equal, keep the evidence for that tree.
If different, save the old result, review `git diff "$R" HEAD` and set `R=$(git rev-parse 'HEAD^{tree}')`.
[Refresh the comparison copies](updating-a-fork.md#check-for-losses-during-an-update) and repeat the comparison and affected checks.
For each affected API suite use the same block below with the new R and a fresh directory.
The API input hash alone excludes some tracked files.
After the comparison, from G run `node scripts/api-e2e-ci.mjs --prepare` with Docker available for the test.
In the same shell use this block once per suite. Replace the example path relative to apps/api.
Use a private absolute D outside the checkout. Stop if the shell block fails. Work alone in this copy. The boundary checks cannot detect a change reverted during execution.

```sh
(
set -eu
out=$(mktemp -d "$D/api.XXXXXXXX")
export API_E2E_OUTPUT="$out"
printf '%s\n' "$out"
node --input-type=module - "$P" "$U" "$R" test/schema-drift.e2e-spec.ts <<'JS'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { hash } from 'node:crypto'
import { preflight } from './scripts/api-e2e/prepare.mjs'
import { executionHash } from './scripts/api-e2e/paths.mjs'
import { actualSuitePath, validateAttempt } from './scripts/api-e2e/validate.mjs'
import { readRows } from './scripts/api-e2e/process.mjs'
const [P,U,R,path] = process.argv.slice(2)
const dir = process.env.API_E2E_OUTPUT
const read = file => readFileSync(dir+'/'+file,'utf8')
const save = (file,value) => writeFileSync(dir+'/'+file,JSON.stringify(value),{flag:'wx'})
const git = (...args) => execFileSync('git',args,{encoding:'utf8'}).trim()
const cmd = ['scripts/api-e2e-ci.mjs','--runTestsByPath','apps/api/'+path]
function snapshot() {
  const head = git('rev-parse','HEAD')
  const marker = git('rev-parse','--git-path','MERGE_HEAD')
  if (existsSync(marker)) {
    assert.equal(head,P)
    assert.equal(readFileSync(marker,'utf8').trim(),U)
  } else {
    assert.equal(git('show','-s','--format=%P %T',head),[P,U,R].join(' '))
  }
  assert.equal(git('write-tree'),R)
  git('diff','--quiet')
  assert.equal(git('ls-files','--others','-z','--exclude-standard'),'')
  assert.equal(git('ls-files','--others','-z','--exclude=node_modules/',
    '--exclude=/apps/api/src/generated/prisma/','--exclude=/packages/shared/dist/',
    '--','scripts','apps/api/src','apps/api/test','apps/api/prisma','packages/shared'),'')
  preflight()
  return {P,U,R,head,cmd,inputs:executionHash(),receipt:readFileSync('.amcore/api-e2e-prepared.json','utf8')}
}
const before = snapshot()
save('before',before)
const {status,signal,error} = spawnSync(process.execPath,cmd,{stdio:'inherit'})
save('exit',{status,signal,error:error?.code})
const after = snapshot()
save('after',after)
assert.deepEqual(after,before)
assert.equal(status,0)
const plan = JSON.parse(read('plan.json'))
const raw = read('focused/report.json'), report = JSON.parse(raw)
for (const x of [plan,report])
  assert.deepEqual([x.sha,x.inputs,x.run,x.runAttempt],[before.head,before.inputs,'local','1'])
assert.deepEqual(plan.shards,[{id:'focused',paths:[path]}])
assert.deepEqual([report.shard,report.paths,report.success,report.attempts.length],['focused',[path],true,1])
const [a] = report.attempts
validateAttempt(a)
assert.equal(actualSuitePath(a),path)
assert.equal(a.absolutePath,process.cwd()+'/'+cmd[2])
assert.match(a.id,/^[a-f0-9-]+$/)
assert.deepEqual(readRows(dir+'/focused/'+a.id+'.jsonl'),a.rows)
assert.deepEqual(JSON.parse(read('focused/'+a.id+'.json')),a.final)
save('verified',{...before,run:a.run,id:a.id,digest:hash('sha256',raw)})
JS
)
```

Require exit 0 and a new `verified` file. Keep the whole directory private, including on failure.
Check the recorded exit first. Missing evidence, a failed cleanup or a changed input invalidates the run.
Compare the SHA-256 of `focused/report.json` with digest and the attempt’s run and id with the saved record.
Keep that record separately with the reviewed R. Local plan run numbers alone cannot distinguish attempts.
Never borrow an earlier result. The plan and report must name the HEAD tested, including the merge commit on a rerun.
The block rejects later descendants. For those, record the new SHA and tree separately and
[run affected suites](adding-tests.md#backend-e2e) with fresh output. Keep full CI.

## Rehearse both histories

This example covers the 0.15 to 0.16 user time setting with PostgreSQL 18 and Prisma 7.10.1.
An earlier-named migration can arrive after newer product migrations. Removing the last directory cannot recreate P.
Adapt the synthetic row, schemas, indexes and constraints to your product. Follow [all rollout checks](updating-a-fork.md#preserve-database-history-and-rehearse-data-changes).

1. Set OLD and MERGED to absolute roots of separate, inspected copies of original P (before projecting settings) and R.
   Verify the files against those trees. Install frozen dependencies with each copy’s tools. Exclude all .env files.
   Inspect both Prisma configs for the explicit test URL. Check `pnpm prisma migrate diff --help` in each apps/api.
2. Use a trusted local Docker engine without container reuse. Never pass an existing database address.
   Create this file once in your private D outside both copies. Each new container supplies its own URL.
   Check its unique ID, generated database and connected user before writing. Stop on any uncertainty.

```sh
(
set -euC
cat > "${D:?}/rehearse.mjs" <<'JS'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { hash, randomUUID } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
const [old,merged] = process.argv.slice(2)
assert(old && merged && old !== merged)
const load = createRequire(merged+'/package.json')
const { PostgreSqlContainer } = load('@testcontainers/postgresql')
const { Client } = load('pg')
const seen = new Set()
async function cleanup(action) {
  try { await action() }
  catch (error) {
    console.error('Cleanup failed',error.code)
    process.exitCode = 1
  }
}
async function rehearse(upgrade) {
  assert(!process.exitCode)
  const name = 'test_'+randomUUID().replaceAll('-','')
  const box = await new PostgreSqlContainer('postgres:18-alpine')
    .withDatabase(name).withUsername(name).withPassword(randomUUID())
    .withLabels({'rehearsal':name}).start()
  try {
    assert(!seen.has(box.getId()))
    seen.add(box.getId())
    console.log(name,box.getId())
    const url = box.getConnectionUri()
    assert.equal(new URL(url).pathname,'/'+name)
    const db = new Client({connectionString:url})
    const rows = async (sql,args) => (await db.query(sql,args)).rows
    const migrate = (cwd,...args) => execFileSync('pnpm',['prisma','migrate',...args],{
      cwd,encoding:'utf8',env:{...process.env,DATABASE_URL:url,E2E_DATABASE_URL:url}
    })
    async function deploy(cwd) {
      migrate(cwd,'deploy')
      migrate(cwd,'status')
      const dir = cwd+'/prisma/migrations/'
      const expected = readdirSync(dir,{withFileTypes:true}).filter(d=>d.isDirectory())
        .map(d=>[d.name,hash('sha256',readFileSync(dir+d.name+'/migration.sql'))]).sort()
      const ledger = await rows('SELECT * FROM public._prisma_migrations')
      assert(expected.length && ledger.every(x=>x.finished_at && !x.rolled_back_at))
      assert.deepEqual(ledger.map(x=>[x.migration_name,x.checksum]).sort(),expected)
      console.log(name,box.getId(),ledger.length)
      return ledger.map(x=>x.id).sort()
    }
    try {
      await db.connect()
      assert.deepEqual(await rows('SELECT current_database() AS db,current_user AS usr'),[{db:name,usr:name}])
      for (const s of ['core','fitness','finance','subscriptions'])
        await db.query('CREATE SCHEMA IF NOT EXISTS '+s)
      const first = await deploy(upgrade ? old : merged)
      const id = randomUUID(), email = id+'@example.invalid'
      await db.query('INSERT INTO core.users(id,email,"emailCanonical","updatedAt") VALUES ($1,$2,$2,now())',[id,email])
      const ids = upgrade ? await deploy(merged) : first
      assert(first.every(x=>ids.includes(x)))
      async function check() {
        assert.deepEqual(await rows('SELECT email,"emailCanonical","displayTimeInUtc" FROM core.users WHERE id=$1',[id]),
          [{email,emailCanonical:email,displayTimeInUtc:false}])
      }
      await check()
      assert.deepEqual(await deploy(merged),ids)
      await check()
      const diff = migrate(merged,'diff','--from-config-datasource','--to-schema','prisma','--script','--exit-code')
      assert(diff.split('\n').includes('-- This is an empty migration.'))
      const indexes = await rows("SELECT indexdef FROM pg_indexes WHERE schemaname='core' AND tablename='users' ORDER BY indexname")
      const keys = await rows("SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid='core.users'::regclass ORDER BY conname")
      assert(indexes.some(x=>x.indexdef.includes('UNIQUE INDEX') && x.indexdef.includes('("emailCanonical")')))
      assert(keys.some(x=>x.def==='PRIMARY KEY (id)'))
      return {indexes,keys}
    } finally { await cleanup(()=>db.end()) }
  } finally { await cleanup(()=>box.stop()) }
}
assert.deepEqual(await rehearse(true),await rehearse(false))
JS
)
```

3. From G run `pnpm resources run -- node "$D/rehearse.mjs" "$OLD/apps/api" "$MERGED/apps/api"`.
   Keep the private log. Require exit 0, two distinct container IDs and cleanup of both. Verify absence by ID.
   Expect old, merged, merged counts for the upgrade and two merged counts for fresh replay.
   Compare names and SQL checksums, preserved data and constraints. Application timestamps may differ.
4. Each database must match the merged schema. Require exit 0 and the explicit empty marker.
   Exit 2 means drift, exit 1 means error. Empty output proves nothing.
   Stop on any failure, including cleanup. Preserve the first error. Check ownership before further cleanup.
   Never reset or rewrite history. [Recover separately](updating-a-fork.md#abort-recover-or-take-a-partial-fix).
   This example cannot prove production volume, grants, restore, shadow replay or objects outside Prisma.
