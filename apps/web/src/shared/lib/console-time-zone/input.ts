type Mode = 'utc' | 'local'

export function localUtcOffset(date = new Date()): string {
  const minutes = -date.getTimezoneOffset()
  const sign = minutes >= 0 ? '+' : '-'
  const hours = String(Math.floor(Math.abs(minutes) / 60)).padStart(2, '0')
  const remainder = String(Math.abs(minutes) % 60).padStart(2, '0')
  return `UTC${sign}${hours}:${remainder}`
}

export function formatInputInstant(value: string, mode: Mode): string {
  const date = new Date(value)
  const shifted =
    mode === 'utc' ? date : new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  const formatted = shifted.toISOString().slice(0, 23)
  return formatted.endsWith('.000') ? formatted.slice(0, 19) : formatted
}

export function parseInputInstant(value: string, mode: Mode): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/.test(value)) return null
  const wall = Date.parse(value + 'Z')
  const full = value + '0000-00-00T00:00:00.000'.slice(value.length)
  if (!Number.isFinite(wall) || new Date(wall).toISOString() !== full + 'Z') return null
  if (mode === 'utc') return full + 'Z'
  const offsets = new Set(
    [-1, 0, 1].map((day) => new Date(wall + day * 86400000).getTimezoneOffset())
  )
  const matches = [...offsets].flatMap((offset) => {
    const candidate = new Date(wall + offset * 60000)
    return candidate.getTimezoneOffset() === offset ? [candidate.toISOString()] : []
  })
  return matches.length === 1 ? matches[0]! : null
}
