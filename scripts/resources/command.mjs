import { spawn } from 'node:child_process'
import { constants } from 'node:os'
import { fileURLToPath } from 'node:url'
import { contextKey } from './store.mjs'
import { bypass, withResources } from './scope.mjs'

const worker = fileURLToPath(new URL('./worker.mjs', import.meta.url))
const signals = ['SIGINT', 'SIGTERM', 'SIGHUP']

export function groupedCommand(command, args) {
  if (bypass() || !process.env[contextKey]) return [command, args]
  return [process.execPath, [worker, command, ...args]]
}

export function runEntry(label, execute) {
  const inherited = process.env[contextKey]
  return withResources(label, async () => {
    if (inherited || !process.env[contextKey]) return execute()
    process.exitCode = await runCommand(process.execPath, process.argv.slice(1))
  })
}

export function runCommand(command, args, options) {
  const [file, argv] = groupedCommand(command, args)
  const detached = file === process.execPath && argv[0] === worker
  return new Promise((resolve, reject) => {
    const child = spawn(file, argv, { ...options, stdio: 'inherit', detached })
    let interrupted
    const forward = (signal) => {
      if (!detached || !child.pid || child.exitCode !== null || child.signalCode !== null) return
      try {
        process.kill(-child.pid, signal)
        interrupted = signal
      } catch (error) {
        if (error.code !== 'ESRCH') console.error(error.message)
      }
    }
    const clean = () => {
      for (const signal of signals) process.off(signal, forward)
    }
    if (detached) for (const signal of signals) process.on(signal, forward)
    child.once('error', (error) => {
      clean()
      reject(error)
    })
    child.once('close', (code, signal) => {
      clean()
      resolve(
        interrupted
          ? 128 + constants.signals[interrupted]
          : (code ?? 128 + constants.signals[signal])
      )
    })
  })
}
