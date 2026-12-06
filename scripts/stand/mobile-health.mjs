import { lookup } from 'node:dns/promises'
import { readFile } from 'node:fs/promises'
import { clearTimeout, setTimeout } from 'node:timers'
import { join } from 'node:path'
import { labels } from './config.mjs'
import { request } from 'node:https'
import { assertMobileInterface } from './mobile-preview.mjs'
import { previewAuthorityDirectory } from './preview-ca.mjs'
import { docker } from './docker.mjs'

async function httpsHealth(m, address, origin) {
  try {
    const ca = await readFile(join(previewAuthorityDirectory(), 'root.crt'))
    const url = new URL(`${m.localePrefix}/login`, origin)
    return await new Promise((resolve) => {
      const req = request(
        url,
        {
          ca,
          family: 4,
          lookup: (_name, options, answer) =>
            options.all ? answer(null, [{ address, family: 4 }]) : answer(null, address, 4),
        },
        (response) => {
          response.resume()
          resolve(response.statusCode)
        }
      )
      const timer = setTimeout(() => req.destroy(new Error('timeout')), 8000)
      req.once('close', () => clearTimeout(timer))
      req.on('error', (error) => resolve(error.code ?? error.message))
      req.end()
    })
  } catch (error) {
    return error.code ?? error.message
  }
}

export async function mobileHealth(m, includeWeb = false) {
  const address = m.mobilePreview?.address
  if (!address) return { https: 'unconfigured' }
  const origin = new URL(m.origins.product)
  let interfaceReady = true
  try {
    assertMobileInterface(address)
  } catch {
    interfaceReady = false
  }
  const [name, https, web] = await Promise.all([
    lookup(origin.hostname, { family: 4, all: true })
      .then((answers) =>
        answers.some((answer) => answer.address === address) ? 'ready' : 'different-address'
      )
      .catch((error) => error.code ?? 'unknown'),
    interfaceReady ? httpsHealth(m, address, origin) : 'interface-unavailable',
    includeWeb ? webState(m) : undefined,
  ])
  return { address, name, https, ...(includeWeb && { web }) }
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
