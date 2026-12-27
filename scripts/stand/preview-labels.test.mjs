import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { previewLabels, snapshotMessages } from './preview-labels.mjs'

test('previewLabels reads both layers of the selected snapshot without a build', async (t) => {
  const snapshot = await mkdtemp(join(tmpdir(), 'preview-labels-'))
  t.after(() => rm(snapshot, { recursive: true, force: true }))
  const dir = join(snapshot, 'apps/web/messages')
  await mkdir(join(dir, 'product'), { recursive: true })
  for (const [locale, login, title] of [
    ['en', 'Snapshot login', 'Orders'],
    ['ru', 'Вход в снимок', 'Заказы'],
  ]) {
    const creation = { title }
    const setupTitle = title + ' setup'
    const administrator = title + ' admin'
    const setup = { title: setupTitle, headings: { administrator }, states: {} }
    const core = {
      auth: { login },
      organizationCreation: creation,
      console: { organizationSetup: setup },
    }
    const product = { auth: { hint: title }, orders: { title } }
    const saveCore = () => writeFile(join(dir, locale + '.json'), JSON.stringify(core))
    await saveCore()
    await writeFile(join(dir, 'product', locale + '.json'), JSON.stringify(product))
    const messages = await snapshotMessages(snapshot, locale)
    assert.deepEqual(messages.auth, { login, hint: title })
    assert.equal(messages.orders.title, title)
    const read = (profile) =>
      previewLabels({ snapshot, baseLocale: locale, consoleEnabled: true }, profile)
    const labels = await read('organization-creation')
    assert.equal(labels.product.submit, login)
    assert.equal(labels.product.creationTitle, title)
    const establishment = 'organization-establishment'
    const consoleLabels = (await read(establishment)).console
    assert.equal(consoleLabels.setupTitle, setupTitle)
    assert.equal(consoleLabels.setupFirstStep, administrator)

    for (const [profile, key, group, field] of [
      ['organization-creation', 'organizationCreation.title', creation, 'title'],
      [establishment, 'console.organizationSetup.title', setup, 'title'],
      [
        establishment,
        'console.organizationSetup.headings.administrator',
        setup.headings,
        'administrator',
      ],
    ]) {
      const original = group[field]
      delete group[field]
      await saveCore()
      await assert.rejects(read(profile), {
        message: `Missing preview heading ${key} for ${locale}`,
      })
      await read('default')
      group[field] = original
    }
    await saveCore()
  }

  const product = join(dir, 'product/en.json')
  const read = () => previewLabels({ snapshot, baseLocale: 'en' }, 'default')
  await assert.rejects(snapshotMessages(snapshot, 'product/en'), /Unknown preview locale/)
  await writeFile(product, '{"auth":{"login":"replacement"}}')
  await assert.rejects(read(), /shadows core: auth.login/)
  await writeFile(product, '{')
  await assert.rejects(read(), /Invalid catalogue JSON/)
  await rm(product)
  await assert.rejects(read(), { code: 'ENOENT' })
})
