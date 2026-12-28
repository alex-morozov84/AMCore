import { isDeepStrictEqual } from 'node:util'
import { readOwner } from './lease-status.mjs'
import { load } from './state.mjs'
import { dataAdmission } from './ownership.mjs'
import { targetProof } from './target-proof.mjs'
import { fixtureSql } from './local-sql.mjs'

const invocations = new WeakMap()
export async function admitInvocation(m, use, dispatch) {
  const held = await readOwner(m.id)
  if (held?.pid !== process.pid) throw new Error('Invocation requires its own active lease')
  if (m.productStand) {
    let operation = use
    if (use === 'local') operation = 'up'
    if (use === 'preview' && m.mobileNames) operation = 'mobile-preview'
    if (
      held.operation !== operation ||
      (use === 'local' && !dispatch) ||
      m.productStand.use !== (use === 'mail' ? 'preview' : use)
    )
      throw new Error('Product invocation does not match the lease')
  }
  const proof = targetProof(m)
  const verify = async () => {
    if (dispatch) await dispatch()
    if (
      targetProof(m) !== proof ||
      targetProof(await load(m.id)) !== proof ||
      !isDeepStrictEqual(held, await readOwner(m.id))
    )
      throw new Error('Invocation lease or admitted target changed')
  }
  await verify()
  await dataAdmission(m, false, verify)
  invocations.set(m, { verify, use, target: globalThis.structuredClone(m) })
}
export async function invocationTarget(m) {
  const admitted = invocations.get(m)
  if (!admitted) throw new Error('Invocation requires admission')
  await admitted.verify()
  return globalThis.structuredClone(admitted.target)
}
export const invocationUse = (m) => invocations.get(m)?.use
export async function invocationSql(m, query, variables = {}) {
  return fixtureSql(await invocationTarget(m), query, variables)
}
export function endInvocation(m) {
  invocations.delete(m)
}
