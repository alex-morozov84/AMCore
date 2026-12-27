import type { INestApplication } from '@nestjs/common'

import type { Env } from '../src/env.js'
import { EnvService } from '../src/env/env.service.js'

/** One positive contract in a serial suite. Keep other settings and existing MFA overrides. */
export async function withOpenAction<T>(
  app: INestApplication,
  flag: 'AUTH_PUBLIC_SIGNUP_ENABLED' | 'ORG_SELF_SERVICE_CREATION_ENABLED',
  action: () => PromiseLike<T>
): Promise<T> {
  const env = app.get(EnvService)
  const original = env.get
  const own = Object.hasOwn(env, 'get')
  const read = original.bind(env)
  env.get = <K extends keyof Env>(key: K) => (key === flag ? (true as Env[K]) : read(key))
  try {
    return await action()
  } finally {
    if (own) env.get = original
    else Reflect.deleteProperty(env, 'get')
  }
}
