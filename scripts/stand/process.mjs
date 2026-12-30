import { writeFileSync, renameSync } from 'node:fs'
import { groupedCommand } from '../resources/command.mjs'
import { contextKey } from '../resources/store.mjs'
import { spawn } from 'node:child_process'
import { processTable, observeGroup, observeTree } from './process-groups.mjs'
import { setRetirementJournal } from './retirement-audit.mjs'

let processDeadline
export function setProcessDeadline(deadline) {
  processDeadline = deadline
}

const allowed = [
  'PATH',
  'HOME',
  'TMPDIR',
  'LANG',
  'LC_ALL',
  'TERM',
  'CI',
  'GITHUB_ACTIONS',
  'AMCORE_RESOURCE_MODE',
  contextKey,
]
export function cleanEnvironment(extra = {}, source = process.env) {
  return {
    ...Object.fromEntries(allowed.filter((key) => source[key]).map((key) => [key, source[key]])),
    NEXT_TELEMETRY_DISABLED: '1',
    HUSKY: '0',
    COMPOSE_PROGRESS: 'plain',
    BUILDKIT_PROGRESS: 'plain',
    ...extra,
  }
}

export const children = new Set()
let journal
let cancellation = new globalThis.AbortController()
export const standCancellationSignal = () => cancellation.signal
export const requestCancellation = () => {
  cancellation.abort(new Error('Stand interrupted'))
}
// Monotonic count of signal attempts, including denied or partial delivery. Unlike the
// cancellation flag it is never reset, so a caller can tell whether anything was signalled
// while it ran (a signalled child that still exits 0 proves nothing about its work).
let signalCount = 0
export const signalsSent = () => signalCount
export const allowCleanup = () => {
  cancellation = new globalThis.AbortController()
}
export function setJournal(path) {
  journal = path
  setRetirementJournal(path)
}
function recordChildren() {
  if (!journal) return
  const tmp = `${journal}.tmp`
  writeFileSync(
    tmp,
    JSON.stringify(
      [...children].map((c) => ({
        pid: c.pid,
        cwd: c.standCwd,
        started: c.standStarted,
        leaderBirth: c.standLeaderStarted,
        absent: c.standGroupAbsent,
        members: c.standMembers,
        closed: c.standClosed,
        draining: c.standDraining,
        proofError: c.standProofError,
        groups: c.standDetached?.map((group) => ({
          pid: group.pid,
          started: group.started,
          leaderBirth: group.leaderBirth,
          members: group.standMembers,
        })),
      }))
    ),
    { mode: 0o600 }
  )
  renameSync(tmp, journal)
}
// Preparation aborts stop the proved group independently of stream closure.
// Only managed runners opt into direct signalling so their own finally can clean resources.
export function run(
  command,
  args,
  {
    cwd,
    env = cleanEnvironment(),
    capture = false,
    input,
    signal,
    graceful = false,
    build = false,
    onOutput,
  } = {}
) {
  if (processDeadline !== undefined) {
    if (processDeadline <= Date.now())
      return Promise.reject(
        Object.assign(new Error('Managed phase deadline exhausted'), { beforeBuildSpawn: build })
      )
    const deadlineSignal = globalThis.AbortSignal.timeout(processDeadline - Date.now())
    signal = signal ? globalThis.AbortSignal.any([signal, deadlineSignal]) : deadlineSignal
  }
  if (cancellation.signal.aborted)
    return Promise.reject(
      Object.assign(new Error('Stand interrupted; new subprocess refused'), {
        beforeBuildSpawn: build,
      })
    )
  return new Promise((resolve, reject) => {
    const [file, argv] = groupedCommand(command, args)
    const child = spawn(file, argv, {
      cwd,
      env: process.env[contextKey] ? { ...env, [contextKey]: process.env[contextKey] } : env,
      detached: true,
      stdio: [
        input === undefined ? 'inherit' : 'pipe',
        capture || onOutput ? 'pipe' : 'inherit',
        'pipe',
      ],
    })
    child.standBuild = build
    child.standCwd = cwd
    child.standStarted = new Date().toISOString()
    if (child.pid) {
      children.add(child)
      try {
        const leader = processTable().find((row) => row.pid === child.pid && row.pgid === child.pid)
        child.standMembers = leader ? [{ pid: leader.pid, started: leader.started }] : []
        child.standLeaderStarted = leader?.started
        updateChild(child)
      } catch (error) {
        child.standProofError = error.message
      }
      recordChildren()
    }
    const monitor = setInterval(() => {
      try {
        updateChild(child)
      } catch (error) {
        child.standProofError = error.message
      }
      recordChildren()
    }, 100)
    let cancellation
    const cancel = () => {
      if (graceful) {
        try {
          signalLeader(child, signal.reason)
        } catch (error) {
          child.standProofError = error.message
          recordChildren()
          interrupted(error)
        }
        return
      }
      cancellation = stopGroups([child]).catch((error) => {
        child.standProofError = error.message
        recordChildren()
        throw error
      })
      // Settle even if an unproved survivor keeps the inherited streams open.
      cancellation.then(() => interrupted(), interrupted)
    }
    const interrupted = (error = new Error('Stand preparation interrupted')) => {
      clearInterval(monitor)
      signal?.removeEventListener('abort', cancel)
      child.stdin?.destroy()
      child.stdout?.destroy()
      child.stderr?.destroy()
      reject(error)
    }
    signal?.addEventListener('abort', cancel, { once: true })
    let inputError
    child.stdin?.on('error', (err) => {
      inputError = err
    })
    let output = ''
    let error = ''
    child.stdout?.on('data', (chunk) => {
      if (capture) output += chunk
      else process.stdout.write(chunk)
      onOutput?.(chunk, 'stdout')
    })
    child.stderr?.on('data', (chunk) => {
      error = (error + chunk).slice(-8000)
      if (!capture) process.stderr.write(chunk)
      onOutput?.(chunk, 'stderr')
    })
    child.on('error', (error) => {
      if (build && !child.pid) error.beforeBuildSpawn = true
      clearInterval(monitor)
      reject(error)
    })
    child.on('close', async (code, exitSignal) => {
      clearInterval(monitor)
      signal?.removeEventListener('abort', cancel)
      child.standClosed = true
      try {
        updateChild(child)
      } catch (error) {
        child.standProofError = error.message
      }
      recordChildren()
      if (cancellation) {
        await cancellation.catch(() => {})
        return
      }
      if (code === 0 && inputError) reject(inputError)
      else if (code === 0) resolve(output)
      else {
        const failure = new Error(
          `${command} failed (${exitSignal ?? code})${capture ? `: ${error.trim()}` : ''}`
        )
        if (build && code !== null) failure.exitCode = code
        failure.stderr = error
        reject(failure)
      }
    })
    if (input !== undefined) child.stdin.end(input)
    if (signal?.aborted) cancel()
  })
}

function updateChild(child) {
  if (!children.has(child)) return false
  if (!observeTree(child)) {
    children.delete(child)
    return false
  }
  delete child.standProofError
  return true
}

export function drainActiveBuild() {
  const build = [...children].find((child) => child.standBuild && !child.standClosed)
  if (!build) return false
  build.standDraining = true
  recordChildren()
  return true
}

let stopping
export function stopChildren() {
  stopping ??= stopGroups().finally(() => {
    stopping = undefined
  })
  return stopping
}

async function stopGroups(targets = children) {
  const began = Date.now()
  const signalled = new Map()
  const pending = () => [...targets].filter((child) => children.has(child))
  while (pending().length) {
    for (const child of pending()) {
      if (!updateChild(child)) continue
      const signal = Date.now() - began >= 5000 ? 'SIGKILL' : 'SIGTERM'
      for (const group of [child, ...(child.standDetached ?? [])]) {
        if (!observeGroup(group) || signalled.get(group) === signal) continue
        // A live member with the recorded birth identity anchors this group.
        try {
          signalCount++
          process.kill(-group.pid, signal)
        } catch (error) {
          if (error.code !== 'ESRCH') throw error
        }
        signalled.set(group, signal)
      }
    }
    recordChildren()
    if (pending().length && Date.now() - began >= 10000)
      throw new Error('Owned process group remains; retain lease/recovery, cleanup incomplete')
    if (pending().length) await new Promise((resolve) => setTimeout(resolve, 50))
  }
  recordChildren()
}

export function signalLeader(child, signal) {
  const leader = processTable().find((row) => row.pid === child.pid)
  if (!leader) return
  if (leader.pgid !== child.pid || leader.started !== child.standLeaderStarted)
    throw new Error('Runner PID identity unproved or reused; cancellation refused')
  signalCount++
  process.kill(child.pid, signal)
}
