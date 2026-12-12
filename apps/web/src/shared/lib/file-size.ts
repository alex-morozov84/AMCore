/** Decimal display only. Always validate the original byte count. */
const units = ['bytes', 'kb', 'mb', 'gb', 'tb'] as const
export function fileSizeLabel(
  bytes: number,
  format: (value: number) => string,
  translate: (key: (typeof units)[number]) => string,
  maximum = false
) {
  let unit = 0
  while (unit < units.length - 1 && bytes >= 1000 ** (unit + 1)) unit++
  const divisor = 1000 ** unit
  const value = maximum && unit > 0 ? Math.floor(bytes / (divisor / 100)) / 100 : bytes / divisor
  return format(value) + ' ' + translate(units[unit]!)
}
