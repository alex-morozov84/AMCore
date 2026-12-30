import { start } from './start.mjs'
import { create } from './create.mjs'
import { cleanup } from './ownership.mjs'
import { standCancellationSignal } from './process.mjs'
import { unresolvedBuilds } from './build-intent.mjs'

const defaults = { start, create, cleanup }

function adoptAllocation(target, source) {
  for (const key of Object.keys(target)) delete target[key]
  Object.assign(target, source)
}

export async function boot(m, fresh, options) {
  const steps = { ...defaults, ...options }
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await steps.start(m, steps.checkLease)
      return
    } catch (error) {
      if (
        standCancellationSignal().aborted ||
        unresolvedBuilds(m).length ||
        !fresh ||
        !error.bindingPorts ||
        !/port is already allocated|address already in use|Bind for .* failed/i.test(
          error.stderr ?? ''
        ) ||
        attempt === 2
      )
        throw error
      const { sourceHash: hash, watchExpected, mobilePreview, login } = m
      const adopt = (allocation) => {
        adoptAllocation(m, allocation)
        m.watchExpected = watchExpected
        if (mobilePreview) m.mobilePreview = mobilePreview
      }
      // The old allocation is purged first, including the images it built. The new
      // identity rebuilds (from the build cache) instead of inheriting images that
      // carry the old stand's ownership labels.
      await steps.cleanup(m, true)
      standCancellationSignal().throwIfAborted()
      const { id, purpose, topology, mocked, mobileNames } = m
      const { fixtureProfile, settingsPolicy, productStand } = m
      const stand = { id, purpose, topology, mocked, mobileNames, login, onAllocated: adopt }
      const next = await steps.create({ ...stand, fixtureProfile, settingsPolicy, productStand })
      if (hash !== next.sourceHash)
        throw new Error('Source changed during bind recovery; start a fresh review iteration')
      adopt(next)
      console.log(`Bind race: new owned allocation ${attempt + 2}/3; images rebuild from cache`)
    }
  }
}
