function publishedVersion(run, selector) {
  const result = run('pnpm', ['view', selector, 'version', '--json'], 20000)
  try {
    const data = result.ok ? JSON.parse(result.out) : null
    const versions = (Array.isArray(data) ? data : [data])
      .filter((value) => typeof value === 'string' && /^\d+\.\d+\.\d+$/.test(value))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    return versions.at(-1) ?? null
  } catch {
    return null
  }
}

export function nextFreshness(run, current) {
  const latest = publishedVersion(run, 'next@latest')
  const sameMajor = current ? publishedVersion(run, `next@${current.split('.')[0]}`) : null
  let status = 'Unknown: check the web lockfile entry or registry access.'
  if (current && latest && sameMajor) {
    status =
      current === latest && current === sameMajor
        ? 'Matches registry latest.'
        : 'Different release available.'
  }
  return [
    '## Next.js releases',
    '',
    '| Locked version | Newest stable in current major | Stable registry latest | Status |',
    '|---|---|---|---|',
    `| ${current ?? 'unknown'} | ${sameMajor ?? 'unavailable'} | ${latest ?? 'unavailable'} | ${status} |`,
    '',
  ]
}
