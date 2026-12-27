import type { OpenAPIObject } from '@nestjs/swagger'

import type { ProductOperation } from '../openapi-inventory'

export const productOperations: readonly ProductOperation[] = []
export const productUploads: readonly string[] = []
export const productChecks: readonly { title: string; verify(document: OpenAPIObject): void }[] = []
