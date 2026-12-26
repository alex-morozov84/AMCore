import 'client-only'

export function deviceZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined
  } catch {
    return undefined
  }
}

export function zoneOffset(timeZone: string, date = new Date()) {
  if (timeZone === 'UTC') return 'UTC'
  try {
    return (
      new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'longOffset' })
        .formatToParts(date)
        .find((p) => p.type === 'timeZoneName')
        ?.value.replace('GMT', 'UTC') ?? timeZone
    )
  } catch {
    return timeZone
  }
}
