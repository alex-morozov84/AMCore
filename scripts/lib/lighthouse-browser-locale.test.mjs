import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { browserLocaleOptions } from '../../apps/web/e2e/support/managed-target.mjs'
import { readLocaleSettings } from './settings-files.mjs'

test('browser locale follows a Russian-default build, with an explicit override', async () => {
  const root = await mkdtemp(join(tmpdir(), 'audit-browser-locale-'))
  try {
    const config = join(root, 'packages/shared/src/config')
    await mkdir(config, { recursive: true })
    for (const enabled of [['en', 'ru'], ['ru']]) {
      await writeFile(
        join(config, 'locales.json'),
        JSON.stringify({ version: 1, enabled, default: 'ru' })
      )
      const target = { baseLocale: readLocaleSettings(root).default }
      assert.deepEqual(browserLocaleOptions(target), { locale: 'ru' })
      assert.deepEqual(browserLocaleOptions(target, 'en-US'), { locale: 'en-US' })
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
