import type { AbstractIntlMessages } from 'next-intl'

/** Also loaded directly by Node during snapshot preparation. Keep imports type-only. */
export function combineMessages<C extends AbstractIntlMessages, P extends AbstractIntlMessages>(
  core: C,
  product: P
): C & P {
  validate(core, 'core')
  validate(product, 'product')
  return extend(core, product, '') as C & P
}

function validate(group: AbstractIntlMessages, path: string): void {
  if (!group || typeof group !== 'object' || Array.isArray(group)) {
    throw new Error('Invalid message group: ' + path)
  }
  for (const [key, value] of Object.entries(group)) {
    const child = path + '.' + key
    if (!key || key.includes('.') || ['__proto__', 'constructor', 'prototype'].includes(key)) {
      throw new Error('Invalid message key: ' + child)
    }
    if (typeof value !== 'string') validate(value, child)
  }
}

/** Both layers may add children of the same group. Neither may replace a leaf. */
function extend(
  core: AbstractIntlMessages,
  product: AbstractIntlMessages,
  prefix: string
): AbstractIntlMessages {
  const result = { ...core }
  for (const [key, value] of Object.entries(product)) {
    if (!Object.hasOwn(core, key)) {
      result[key] = value
      continue
    }
    const original = core[key]
    if (typeof original !== 'object' || typeof value !== 'object') {
      throw new Error('Product message shadows core: ' + prefix + key)
    }
    result[key] = extend(original, value, prefix + key + '.')
  }
  return result
}
