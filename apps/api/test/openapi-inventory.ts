import type { SecurityRequirementObject } from '@nestjs/swagger'

export interface ExpectedResponse {
  status: string | readonly string[]
  kind: 'json' | 'none' | 'redirect' | 'text' | 'html' | 'stream' | 'binary'
}

export interface ProductOperation extends ExpectedResponse {
  key: string
  security: SecurityRequirementObject[]
}

/** Check each row before inserting it, including repeated keys within the product. */
export function operationInventory(
  core: Record<string, ExpectedResponse>,
  product: readonly ProductOperation[]
): Record<string, ExpectedResponse> {
  const operations = { ...core }
  for (const row of product) {
    if (Object.hasOwn(operations, row.key)) throw new Error('Duplicate API operation ' + row.key)
    operations[row.key] = row
  }
  return operations
}
