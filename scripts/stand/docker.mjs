import { run } from './process.mjs'
import { withPinnedEngine } from './docker-session.mjs'
import { withDockerAttempt } from '../resources/scope.mjs'

export async function engine({ watch = false, signal } = {}) {
  const context = (await run('docker', ['context', 'show'], { capture: true, signal })).trim()
  const [info] = JSON.parse(
    await run('docker', ['context', 'inspect', context], { capture: true, signal })
  )
  const endpoint = info.Endpoints.docker.Host
  if (!endpoint.startsWith('unix://'))
    throw new Error('Managed stands require a local Unix Docker engine')
  const version = (
    await run('docker', ['--context', context, 'compose', 'version', '--short'], {
      capture: true,
      signal,
    })
  ).trim()
  const [major, minor, patch] = version.replace(/^v/, '').split('.').map(Number)
  if (!(major > 2 || (major === 2 && (minor > 24 || (minor === 24 && patch >= 4))))) {
    throw new Error('Managed stands require Compose >=2.24.4')
  }
  if (watch && !(major > 5 || (major === 5 && minor >= 5)))
    throw new Error(
      'Auto-update requires Docker Compose >=5.5.0. Upgrade Docker Compose and retry.'
    )
  return { context, endpoint }
}
export function withDockerEngine(m, action) {
  return withPinnedEngine(m.engine, action, { prove: engine, run })
}
export function docker(m, args, options = {}) {
  const execute = () => withDockerEngine(m, (runCommand) => runCommand(args, options))
  return args[0] === 'build' ? withDockerAttempt(execute) : execute()
}
export function composeArguments(m) {
  const args = [
    'compose',
    '--project-directory',
    m.snapshot,
    '--env-file',
    m.envFile,
    '-p',
    m.project,
    '--profile',
    'local-infra',
    '-f',
    `${m.snapshot}/docker-compose.yml`,
  ]
  if (m.productAdminHost)
    args.push('--profile', 'edge', '-f', `${m.snapshot}/docker/compose/product-admin-host.yml`)
  else if (m.topology === 'host')
    args.push('--profile', 'edge', '-f', `${m.snapshot}/docker/compose/console-host.yml`)
  return [...args, '-f', m.overlay]
}
export function compose(m, args, options = {}) {
  const [action, ...rest] = args
  const seed = action === 'run' && rest.at(-1) === 'seed'
  const prefix = [...composeArguments(m), ...(seed ? ['-f', '-'] : [])]
  if (seed && !m.images?.seed) throw new Error('Seed requires a verified local image')
  const command = [...prefix, action, ...(action === 'up' ? ['--no-build'] : []), ...rest]
  if (action === 'up' && rest.includes('-d'))
    return withDockerEngine(m, (execute) =>
      execute(command, options).catch((error) => {
        error.bindingPorts = true
        throw error
      })
    )
  return docker(
    m,
    command,
    seed
      ? {
          ...options,
          input: 'services:\n  seed:\n    build: !reset null\n    pull_policy: never\n',
        }
      : options
  )
}
export async function inspect(m, kind, id) {
  return JSON.parse(await docker(m, [kind, 'inspect', id], { capture: true }))[0]
}
