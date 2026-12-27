import { previewOrigins } from './preview-addresses.mjs'
import { lookup } from 'node:dns/promises'
import { lstat, readFile } from 'node:fs/promises'
import { clearTimeout, setTimeout } from 'node:timers'
import { join } from 'node:path'
import { standHostnames } from './hostnames.mjs'
import { directory } from './state.mjs'
import { labels } from './config.mjs'
import { request } from 'node:https'
import { assertMobileInterface } from './mobile-preview.mjs'
import { previewAuthorityDirectory } from './preview-ca.mjs'
import { docker } from './docker.mjs'

async function httpsHealth(m, address, origin, limit = 8000, caDir, signal) {
  try {
    const file = join(caDir ?? previewAuthorityDirectory(), 'root.crt')
    if (caDir && !(await lstat(file)).isFile()) return 'invalid-ca'
    const ca = await readFile(file)
    const url = new URL(`${m.localePrefix}/login`, origin)
    return await new Promise((resolve) => {
      const req = request(
        url,
        {
          ca,
          signal,
          family: 4,
          lookup: caDir
            ? (_name, options, answer) =>
                options.all ? answer(null, [{ address, family: 4 }]) : answer(null, address, 4)
            : undefined,
        },
        (response) => {
          const connected = response.socket.remoteAddress === address
          if (caDir) response.destroy()
          else response.resume()
          resolve(connected ? response.statusCode : 'different-address')
        }
      )
      const timer = setTimeout(() => req.destroy(new Error('timeout')), limit)
      req.once('close', () => clearTimeout(timer))
      req.on('error', (error) => resolve(error.code ?? error.message))
      req.end()
    })
  } catch (error) {
    return error.code ?? error.message
  }
}

export async function mobileHealth(m, includeWeb = false, signal) {
  const address = m.mobilePreview?.address
  if (!address) return { https: 'unconfigured' }
  const origins = previewOrigins(m)
  let interfaceReady = true
  try {
    assertMobileInterface(address)
  } catch {
    interfaceReady = false
  }
  const sites = await Promise.all(
    origins.map(async (origin) => {
      const name = await lookup(origin.hostname, { family: 4, all: true })
        .then((rows) =>
          rows.length && rows.every((row) => row.address === address)
            ? 'ready'
            : 'different-address'
        )
        .catch((error) => error.code ?? 'unknown')
      const https = interfaceReady
        ? await httpsHealth(m, address, origin, undefined, undefined, signal)
        : 'interface-unavailable'
      return { hostname: origin.hostname, name, https }
    })
  )
  const failed = sites.find((site) => site.https !== 200 || site.name !== 'ready')
  return { address, ...(failed ?? sites[0]), sites, ...(includeWeb && { web: await webState(m) }) }
}

async function webState(m) {
  try {
    const output = await docker(m, ['inspect', '--type', 'container', `${m.project}-web-1`], {
      capture: true,
    })
    const [container] = JSON.parse(output)
    if (
      container.Config.Labels['com.docker.compose.project'] !== m.project ||
      container.Config.Labels['com.docker.compose.service'] !== 'web' ||
      Object.entries(labels(m)).some(([key, value]) => container.Config.Labels[key] !== value)
    )
      return { state: 'unknown' }
    const { Status: state, OOMKilled: oomKilled, ExitCode: exitCode } = container.State
    return { state, oomKilled, exitCode }
  } catch {
    return { state: 'unknown' }
  }
}

export async function portalProbe(m, probe = httpsHealth, resolveName = lookup) {
  if (m.purpose !== 'preview' || m.topology !== 'host') return { https: 'not-applicable' }
  const origin = new URL(m.origins.product)
  const expected = standHostnames(m).product
  if (
    origin.href !== `https://${expected}:${m.ports.tls}/` ||
    !Number.isInteger(m.ports.tls) ||
    typeof m.localePrefix !== 'string' ||
    !/^(?:\/[a-zA-Z0-9-]+)?$/.test(m.localePrefix)
  )
    throw new Error('Invalid preview target')
  const address = m.mobileNames ? m.mobilePreview?.address : '127.0.0.1'
  if (m.mobileNames) {
    try {
      assertMobileInterface(address)
    } catch {
      return { https: 'interface-unavailable' }
    }
  }
  const ca = m.mobileNames || m.desktopTls ? previewAuthorityDirectory() : directory(m.id)
  const dns = resolveName(expected, { family: 4, all: true })
    .then((rows) => (rows.some((row) => row.address === address) ? 'ready' : 'different-address'))
    .catch((error) => error.code ?? 'unknown')
  let timer
  const deadline = new Promise((resolve) => {
    timer = setTimeout(resolve, 3000, 'timeout')
  })
  const name = Promise.race([dns, deadline]).finally(() => clearTimeout(timer))
  const limitMs = 15000
  const start = performance.now()
  const https = await probe(m, address, origin, limitMs, ca)
  const elapsedMs = Math.round(performance.now() - start)
  return {
    https,
    elapsedMs,
    limitMs,
    lateResponse: typeof https === 'number' && elapsedMs > 8000,
    name: await name,
  }
}
