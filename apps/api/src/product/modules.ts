import type { ModuleMetadata } from '@nestjs/common'

type Imports = NonNullable<ModuleMetadata['imports']>

export const productWebImports: Imports = []

/** Create worker-only dynamic imports here, once per worker or combined root. */
export function productWorkerImports(): Imports {
  return []
}
