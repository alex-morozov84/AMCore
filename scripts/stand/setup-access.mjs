import { cleanEnvironment, run } from './process.mjs'
import { withDockerEngine } from './docker.mjs'
import { dataAdmission } from './ownership.mjs'
import { invocationTarget, invocationUse } from './invocation.mjs'
import { targetProof } from './target-proof.mjs'
import { fixtureSql } from './local-sql.mjs'

async function active() {
  const { AMCORE_STAND_MANIFEST, AMCORE_STAND_TOKEN } = process.env
  const env = cleanEnvironment({ AMCORE_STAND_MANIFEST, AMCORE_STAND_TOKEN })
  const args = [`${import.meta.dirname}/active.mjs`]
  return JSON.parse(await run(process.execPath, args, { env, capture: true }))
}

export async function setupInput(limit) {
  const m = await active()
  let input = ''
  for await (const chunk of process.stdin) {
    input += chunk
    if (Buffer.byteLength(input) > limit) throw new Error('oversize')
  }
  return [m, JSON.parse(input)]
}

export async function setupAccess(m, request) {
  const proof = targetProof(m)
  const e2e = m.purpose === 'e2e'
  const verify = async () => {
    const current = e2e ? await active() : await invocationTarget(m)
    if (targetProof(current) !== proof || targetProof(m) !== proof)
      throw new Error('Setup target changed')
  }
  await verify()
  await dataAdmission(m, false, verify)
  let args
  if (m.productStand) {
    const use = e2e ? 'e2e' : invocationUse(m)
    if (use === 'mail' ? !request.to : use !== m.productStand.use)
      throw new Error('Wrong product setup use')
    const { productSetupRequest } = await import('./product-setup.mjs')
    const decision = await productSetupRequest(m, use, request, fixtureSql)
    if (decision !== true) {
      if (!Array.isArray(decision) || !request.command || decision[0] !== request.command)
        throw new Error('Product setup refused')
      args = decision
    }
  }
  const execute = (id, program, { argv = [], input } = {}) =>
    withDockerEngine(m, async (run) => {
      await verify()
      const command = ['exec', '-i', id, 'node', '-e', program, ...argv]
      const result = await run(command, { capture: true, input })
      await verify()
      return result
    })
  return { execute, args }
}
