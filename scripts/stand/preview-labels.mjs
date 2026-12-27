import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'

import { LOCALE_CATALOGUES } from '../lib/settings-files.mjs'

/** Only read data from the admitted snapshot. Load the combiner from this checkout. */
export async function snapshotMessages(snapshot, locale) {
  if (!LOCALE_CATALOGUES.includes(locale)) throw new Error('Unknown preview locale')
  const { combineMessages } = createRequire(import.meta.url)('../../apps/web/src/i18n/catalogue.ts')
  const read = async (layer) => {
    const file = join(snapshot, 'apps/web/messages', layer, `${locale}.json`)
    const source = await readFile(file, 'utf8')
    try {
      return JSON.parse(source)
    } catch {
      throw new Error('Invalid catalogue JSON: ' + file)
    }
  }
  return combineMessages(await read(''), await read('product'))
}

// An undefined Playwright role name matches any heading, even with exact: true.
function checkHeadings(messages, profile, locale) {
  function requireHeading(key, text) {
    if (typeof text !== 'string' || !text.trim())
      throw new Error(`Missing preview heading ${key} for ${locale}`)
  }
  if (profile === 'organization-creation')
    requireHeading('organizationCreation.title', messages.organizationCreation?.title)
  if (profile === 'organization-establishment') {
    const setup = messages.console?.organizationSetup
    requireHeading('console.organizationSetup.title', setup?.title)
    requireHeading(
      'console.organizationSetup.headings.administrator',
      setup?.headings?.administrator
    )
  }
}

export async function previewLabels(m, profile) {
  const messages = await snapshotMessages(m.snapshot, m.baseLocale)
  checkHeadings(messages, profile, m.baseLocale)
  const labels = {
    product: {
      email: messages.auth.email,
      password: messages.auth.password,
      submit: messages.auth.login,
      creationTitle: messages.organizationCreation.title,
      create: messages.organizationCreation.create,
      organizationName: messages.organizationCreation.name,
      cancelCreation: messages.organizationCreation.cancel,
    },
  }
  if (m.operatorMfa) {
    const t = messages.accountMfa
    labels.mfa = {
      connectApp: t.connectApp,
      qrLabel: t.qrLabel,
      appCode: t.appCode,
      continue: t.continue,
      codesDescription: t.codesDescription,
      backupCodesTitle: t.backupCodesTitle,
      savedCheckbox: t.savedCheckbox,
      finishSetup: t.finishSetup,
    }
  }
  if (m.consoleEnabled)
    labels.console = {
      email: messages.console.loginEmail,
      password: messages.console.loginPassword,
      submit: messages.console.signIn,
      setupTitle: messages.console.organizationSetup.title,
      setupFirstStep: messages.console.organizationSetup.headings.administrator,
      setupStates: Object.values(messages.console.organizationSetup.states),
    }
  return labels
}
