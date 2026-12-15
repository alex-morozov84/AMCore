import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { cpus } from 'node:os'
import { performance } from 'node:perf_hooks'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const read = (file) => readFile(file, 'utf8').catch(() => '')
const probe = (file, args) =>
  exec(file, args, { timeout: 750, maxBuffer: 16384, env: { ...process.env, LC_ALL: 'C' } })
    .then(({ stdout }) => stdout)
    .catch(() => '')
const thermalScript = 'ObjC.import("Foundation"); String($.NSProcessInfo.processInfo.thermalState)'

function cpuSample() {
  const values = cpus()
  return values.reduce(
    (sum, { times }) => ({
      idle: sum.idle + times.idle,
      total: sum.total + Object.values(times).reduce((a, b) => a + b, 0),
      count: values.length,
    }),
    { idle: 0, total: 0, count: 0 }
  )
}

function cpuIdle(before, after) {
  const elapsed = after.total - before.total
  const idle = after.idle - before.idle
  if (before.count && before.count === after.count && elapsed > 0 && idle >= 0 && idle <= elapsed)
    return idle / elapsed
}

function swapSample(text) {
  const pageSize = Number(/page size of (\d+)/.exec(text)?.[1])
  const swapIn = Number(/^Swapins:\s+(\d+)/m.exec(text)?.[1])
  const swapOut = Number(/^Swapouts:\s+(\d+)/m.exec(text)?.[1])
  if (pageSize && Number.isFinite(swapIn) && Number.isFinite(swapOut))
    return { pageSize, swapIn, swapOut }
}

function swapRate(before, after, duration) {
  if (!before || !after || before.pageSize !== after.pageSize) return
  const inside = after.swapIn - before.swapIn
  const outside = after.swapOut - before.swapOut
  if (inside >= 0 && outside >= 0) return ((inside + outside) * after.pageSize) / 1048576 / duration
}

export function macMemorySignals(pressure, swap) {
  const known = /^(1|2|4)$/.test(pressure)
  return {
    memory: known ? pressure === '4' || (pressure === '2' && swap === undefined) : undefined,
    swap: swap === undefined ? undefined : swap >= (pressure === '1' ? 32 : 8),
  }
}

async function macPressure(initialSwap, started) {
  const [thermal, pressure, vm] = await Promise.all([
    probe('/usr/bin/osascript', ['-l', 'JavaScript', '-e', thermalScript]),
    probe('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level']),
    probe('/usr/bin/vm_stat', []),
  ])
  const swap = swapRate(initialSwap, swapSample(vm), (performance.now() - started) / 1000)
  const thermalKnown = /^[0-3]$/.test(thermal.trim())
  return {
    thermal: thermalKnown ? /^[23]$/.test(thermal.trim()) : undefined,
    ...macMemorySignals(pressure.trim(), swap),
  }
}

async function linuxPressure() {
  const [memory, psi] = await Promise.all([read('/proc/meminfo'), read('/proc/pressure/memory')])
  const available = Number(/^MemAvailable:\s+(\d+)/m.exec(memory)?.[1])
  const total = Number(/^MemTotal:\s+(\d+)/m.exec(memory)?.[1])
  const stall = Number(/^some avg10=(\d+(?:\.\d+)?)/m.exec(psi)?.[1])
  const complete = total > 0 && available >= 0 && available <= total
  return {
    memory: complete ? available / total < 0.1 : undefined,
    ...(Number.isFinite(stall) ? { stalls: stall >= 5 } : {}),
  }
}

export async function samplePressure(windowMs, signal) {
  const mac = process.platform === 'darwin'
  const firstSwap = mac ? swapSample(await probe('/usr/bin/vm_stat', [])) : undefined
  const first = cpuSample()
  const started = performance.now()
  await delay(windowMs, undefined, { signal })
  const idle = cpuIdle(first, cpuSample())
  const duration = performance.now() - started
  const host = mac ? await macPressure(firstSwap, started) : await linuxPressure()
  if (duration > windowMs + 1000 || performance.now() - started > windowMs + 1500) return {}
  return {
    'high CPU load': idle === undefined ? undefined : idle < 0.2,
    'memory pressure': host.memory,
    ...(mac ? { 'thermal pressure': host.thermal, 'active swapping': host.swap } : {}),
    ...(host.stalls !== undefined ? { 'memory stalls': host.stalls } : {}),
  }
}

export function createPressureGate(sample = samplePressure, now = () => performance.now()) {
  let recovered = 0
  let incomplete = 0
  let recovering = false
  let previous = 0
  const overloads = new Set()
  function settle() {
    recovering = true
    recovered = 0
  }
  return {
    reset() {
      incomplete = 0
      previous = 0
      settle()
    },
    async check(signal) {
      if (previous && now() - previous > 1500) settle()
      const reading = await sample(recovering ? 2000 : 1000, signal)
      previous = now()
      const current = Object.entries(reading)
      const known = current.filter(([, value]) => typeof value === 'boolean')
      const complete = !!current.length && known.length === current.length
      incomplete = complete ? 0 : incomplete + 1
      for (const [reason, busy] of known) {
        if (busy) overloads.add(reason)
        else overloads.delete(reason)
      }
      const reasons = [...overloads].map((reason) =>
        reading[reason] === true ? reason : `recovery from ${reason} unconfirmed`
      )
      const reason = reasons.join(', ')
      if (reason || !known.length || (!complete && incomplete < 2)) {
        settle()
        return { reason: reason || 'load data unavailable' }
      }
      if (recovering && ++recovered < 3) return { reason: 'checking that load has settled' }
      return { ready: true, reason: complete ? '' : 'limited load data; one slot available' }
    },
  }
}
