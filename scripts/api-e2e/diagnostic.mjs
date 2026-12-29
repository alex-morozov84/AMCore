import Reporter from './reporter.cjs'

export function recordDiagnostic(attempt, error, phase) {
  const message = error instanceof Error ? error.message : String(error)
  attempt.lifecycleFailure = true
  attempt.diagnostic ??= message
  attempt.diagnostics ??= []
  attempt.diagnostics.push({ phase, message })
}

export function displayPath(path) {
  return path.toWellFormed().replace(/[^\p{L}\d _./-]/gu, (char) => encodeURIComponent(char))
}

function assertionFailure(attempt, suite, tests) {
  const index = tests.findIndex((test) => test?.status === 'failed')
  if (index < 0) return
  const title =
    Number.isSafeInteger(suite.titleIndex) && suite.titleIndex >= 0
      ? Reporter.titles(attempt.absolutePath)[suite.titleIndex]
      : undefined
  const reason = suite.matcher === 'toBe' ? 'toBe comparison failed' : 'Jest assertion failed'
  return `test ${title ? '"' + title + '"' : '#' + (index + 1)} failed (${reason})`
}

// Select labels from observed facts. Neither reporter text nor thrown messages are safe for CI.
export function describeAttempt(attempt) {
  const rows = Array.isArray(attempt.rows) ? attempt.rows : []
  function event(name) {
    const matches = rows.filter((row) => row?.event === name)
    const row = matches[0]
    if (matches.length === 1 && row.attempt === attempt.id && row.pid === attempt.pid) return row
  }
  const end = event('suite-end')
  const suite = end?.path === attempt.absolutePath ? end : undefined
  const terminal = event('terminal')
  const tests = Array.isArray(suite?.assertions) ? suite.assertions : []
  const phases = new Set(attempt.diagnostics?.map((item) => item.phase))
  const causes = []

  if (suite?.runtimeError) causes.push('suite runtime error')
  if (attempt.spawns > 1) causes.push('replayed process')
  if (
    tests.some(
      (t) =>
        (Number.isInteger(t?.invocations) && t.invocations > 1) ||
        (Array.isArray(t?.retryReasons) && t.retryReasons.length)
    )
  )
    causes.push('retried test')
  if (tests.some((t) => ['pending', 'todo', 'disabled'].includes(t?.status)))
    causes.push('skipped test')
  if (attempt.closed && !attempt.signal && ![0, 1].includes(attempt.exit))
    causes.push('abnormal process exit')
  if (attempt.signal) causes.push('process terminated by signal')
  if (attempt.forced) causes.push('forced termination')
  if (phases.has('execution')) causes.push('execution failed')
  if (
    phases.has('report') ||
    (attempt.closed &&
      (!event('run-start') ||
        event('suite-start')?.path !== attempt.absolutePath ||
        !suite ||
        typeof terminal?.success !== 'boolean' ||
        terminal.success !== attempt.final?.success ||
        tests.some((t) => !Number.isInteger(t?.invocations) || !Array.isArray(t?.retryReasons))))
  )
    causes.push('incomplete or invalid report')
  if (
    phases.has('cleanup') ||
    !attempt.clean ||
    rows.some((row) => /cleanup-fail/.test(row?.event))
  )
    causes.push('cleanup failed')
  if (attempt.lifecycleFailure && !causes.length)
    causes.push(attempt.closed ? 'incomplete or invalid report' : 'process did not close')
  const failure = assertionFailure(attempt, suite, tests)
  if (failure) causes.unshift(failure)
  return `${displayPath(attempt.path)}: ${causes.join(', ') || 'abnormal process exit'}`
}
