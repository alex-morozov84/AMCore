import { registerGroup } from './scope.mjs'

try {
  await registerGroup()
  process.execve('/usr/bin/env', ['env', ...process.argv.slice(2)], process.env)
  throw new Error('Could not launch the registered resource command')
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
