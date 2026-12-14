import { withResources } from './resources/scope.mjs'
import { run } from './stand/process.mjs'
import { root } from './stand/state.mjs'
import { cancellation } from './stand/cancellation.mjs'

await withResources('console-session-e2e', async () => {
  const operation = await cancellation()
  try {
    await run(
      process.execPath,
      ['scripts/stand.mjs', 'e2e', '--lane', 'console-real-stack', '--id', operation.standId],
      {
        cwd: root,
        signal: operation.signal,
        graceful: true,
      }
    )
  } catch (error) {
    if (!operation.interrupted) throw error
    console.error(`Wrapper cancelled: ${error.message}`)
  } finally {
    await operation.finish()
  }
}).catch((error) => {
  console.error(error.message)
  process.exitCode = error.exitCode ?? 1
})
