import type {
  PlaywrightTestConfig,
  PlaywrightTestOptions,
  PlaywrightWorkerOptions,
} from '@playwright/test'
export interface ManagedTarget {
  id: string
  uuid: string
  fixtureProfile?: string
  consoleTopology: 'path' | 'host'
  consoleSlug: string
  baseLocale: string
  purpose: string
  topology: string
  worktree: string
  snapshot: string
  sourceHash: string
  ports: { web: number; api: number; redis: number; tls: number }
  origins: {
    product: string
    console: string
    api: string
    staff?: string
    metrics?: string
  }
  hostnames: { product: string; console: string; api: string; staff?: string }
  caFile?: string
  mockTls?: { dir: string; pin: string }
  relay: string
  lane: string
}
export function activeTarget(): ManagedTarget
export function browserLocaleOptions(
  target: Pick<ManagedTarget, 'baseLocale'>,
  locale?: string
): { locale: string }
export function testOptions(): Partial<PlaywrightTestOptions & PlaywrightWorkerOptions>
export function outputPaths(): Pick<PlaywrightTestConfig, 'outputDir' | 'reporter'>
export function guardedExec(service: string, ...args: string[]): string

export function guardedSql(query: string, variables?: Record<string, string | number>): string
