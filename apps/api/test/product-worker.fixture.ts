import { jest } from '@jest/globals'

import {
  ScheduledJob,
  type ScheduledJobDefinition,
} from '../src/infrastructure/schedule/scheduled-job'

export const probeJob = {
  id: 'product-worker-probe',
  family: 'per-replica',
  schedule: { kind: 'interval', everyMs: 60_000 },
  graceMs: 0,
} satisfies ScheduledJobDefinition

export class ProductWorkerProbe {
  @ScheduledJob(probeJob)
  tick(): never {
    throw new Error('Role inspection must never start a timer')
  }
}

/** Exercise the real composition even on an empty starter. Keep every installed product module. */
export async function includeWorkerProbe(): Promise<void> {
  const product = await import('../src/product/modules.js')
  class ProbeModule {}
  jest.unstable_mockModule('../src/product/modules.js', () => ({
    ...product,
    productWorkerImports: () => [
      ...product.productWorkerImports(),
      Promise.resolve({ module: ProbeModule, providers: [ProductWorkerProbe] }),
    ],
  }))
}
