// Local, opt-in design tooling. This entry point never downloads or registers a skill.
import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { readMarkdownField } from './lib/actions.mjs'
import { readUiDesign } from './lib/ui-design.mjs'

const pins = {
  'universal.zip': '91db45cbe75895da50e14be0295e76ea685cd8f72e6e5dc3f1b1c28ae631e654',
  'impeccable-darwin-arm64': '4259718ccdbf4152b70dc0fada0e7242479046fc579e5fb3f8f7841db373e1f4',
  LICENSE: '02bb8c3b4e70190e3986c0404ad2fd8d639b4f534252d82379cc1b502b6d1812',
  'NOTICE.md': '8c71f64b2cfcfedcb927ae7e3ef2220279f5c516611d3f5487b291add8cc1308',
}

function verifyChoice(root) {
  const context = readFileSync(join(root, 'PROJECT_CONTEXT.md'), 'utf8')
  if (
    context.match(/^[ \t]*[-*+][ \t]+\*\*Mode:\*\*/gim)?.length !== 1 ||
    readMarkdownField(context, 'Mode') !== '`downstream-product`' ||
    readUiDesign(context, (en) => en) !== 'impeccable'
  )
    throw new Error('Select impeccable in the downstream product first.')
}

function readKit(directory) {
  const files = {}
  for (const [file, hash] of Object.entries(pins)) {
    const path = join(directory, file)
    if (!lstatSync(path).isFile()) throw new Error(`Expected a regular file: ${file}`)
    const bytes = readFileSync(path)
    if (createHash('sha256').update(bytes).digest('hex') !== hash)
      throw new Error(`SHA-256 mismatch: ${file}`)
    files[file] = bytes
  }
  return files
}

function privateDirectory(path, root) {
  const dir = realpathSync(path)
  const stat = lstatSync(dir)
  if (
    !stat.isDirectory() ||
    stat.uid !== process.getuid() ||
    (stat.mode & 0o077) !== 0 ||
    dir === root ||
    dir.startsWith(root + sep)
  ) {
    throw new Error('Use an owner-only directory outside the checkout.')
  }
  return dir
}

// Keep one session HOME across polls. Never read or execute a previously unpacked tool.
function prepare(files, home, run) {
  for (const [name, bytes] of Object.entries(files))
    writeFileSync(join(run, name), bytes, {
      flag: 'wx',
      mode: name.startsWith('impeccable-') ? 0o700 : 0o600,
    })
  const skill = join(run, '.agents/skills/impeccable')
  const env = {
    PATH: '/usr/bin:/bin',
    HOME: home,
    TMPDIR: home,
    IMPECCABLE_HOME: home,
    IMPECCABLE_SKILL_DIR: skill,
    // Never probe unrelated projects on common development ports.
    IMPECCABLE_DEV_URL_CANDIDATES: '',
    IMPECCABLE_OFFLINE: '1',
    IMPECCABLE_NO_UPDATE_CHECK: '1',
    IMPECCABLE_NO_TELEMETRY: '1',
    DO_NOT_TRACK: '1',
  }
  // The pinned archive was checked for paths and links before selecting this release.
  execFileSync('/usr/bin/unzip', ['-q', 'universal.zip', '.agents/skills/impeccable/*'], {
    cwd: run,
    env,
  })
  rmSync(join(run, 'universal.zip'))
  const engine = join(run, 'impeccable-darwin-arm64')
  const version = execFileSync(engine, ['engine-probe'], { cwd: run, env, encoding: 'utf8' })
  if (version.trim() !== 'impeccable-engine 0.1.51') throw new Error('Unexpected engine version')
  return { engine, env, skill }
}

// Only the interactive helpers and their children inherit this network restriction.
// Applying it to first-viewport would cause the engine to disable Chromium's sandbox.
const loopback = `(version 1)
(allow default)
(deny network*)
(allow network-bind (local ip "localhost:*"))
(allow network-inbound (local ip "localhost:*"))
(allow network-outbound (remote ip "localhost:*"))`

function main([kit, session, work, command, ...args]) {
  const root = realpathSync(join(import.meta.dirname, '..'))
  verifyChoice(root)
  if (!command)
    throw new Error('Usage: node scripts/impeccable.mjs KIT SESSION WORK COMMAND [ARGS...]')
  const directory = privateDirectory(kit, root)
  const files = readKit(directory)
  if (command === 'verify') {
    console.log('Verified Impeccable 4.13.16 / 0.1.51 (darwin-arm64) and notices')
    return
  }
  if (process.platform !== 'darwin' || process.arch !== 'arm64')
    throw new Error('Requires macOS arm64')
  const home = privateDirectory(session, root)
  const cwd = privateDirectory(work, root)
  const paths = [root, directory, home, cwd]
  if (
    new Set(paths).size !== paths.length ||
    paths.some((parent) => paths.some((child) => child.startsWith(parent + sep)))
  )
    throw new Error('Keep kit, session, work and checkout separate.')
  if (
    !/^(instructions|context|audit-storage|critique-storage|measure|font-match|shot|comp-spec|comp-diff|component-review|world|embed-prompt|build-phase|design-compact|signals|motion-capture|surface-brief|concept-seed|serve-question|detect|detect-csp|first-viewport|live|live-(accept|poll|insert|status|resume|wrap|complete|server|generate))$/.test(
      command
    )
  )
    throw new Error('Unsupported design operation')
  const run = mkdtempSync(join(home, 'run-'))
  let keep = false
  try {
    const tool = prepare(files, home, run)
    // Instructions and background servers still need this directory after exit.
    keep =
      ['instructions', 'live', 'live-generate'].includes(command) ||
      (command === 'live-server' && args[0] !== 'stop') ||
      (command === 'serve-question' && args.includes('--start'))
    execute(tool, cwd, command, args)
  } finally {
    if (!keep) rmSync(run, { recursive: true, force: true })
  }
}

function execute({ engine, env, skill }, cwd, command, args) {
  if (command === 'instructions') {
    console.log(skill)
    return
  }
  // 0.1.51 loads Google Fonts when a browser is found. An explicit non-executable
  // selects its bundled catalogue ranking. Deny network even if discovery changes.
  const fonts = command === 'font-match'
  if (fonts) env.IMPECCABLE_BROWSER = '/dev/null'
  const policy = fonts ? '(version 1)(allow default)(deny network*)' : loopback
  const local = fonts || command.startsWith('live') || command === 'serve-question'
  if (command.startsWith('live') && process.env.AMCORE_DESIGN_PORT) {
    const port = process.env.AMCORE_DESIGN_PORT
    if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535)
      throw new Error('Expected the local example server port')
    env.IMPECCABLE_DEV_URL_CANDIDATES = 'http://127.0.0.1:' + port
  }
  const result = local
    ? spawnSync('/usr/bin/sandbox-exec', ['-p', policy, engine, command, ...args], {
        cwd,
        env,
        stdio: 'inherit',
      })
    : spawnSync(engine, [command, ...args], { cwd, env, stdio: 'inherit' })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
}

try {
  main(process.argv.slice(2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
