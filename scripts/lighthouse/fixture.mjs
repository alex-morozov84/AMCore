import { randomUUID } from 'node:crypto'
import { loginViaUi, TEST_PASSWORD } from '../../apps/web/e2e/real-stack/helpers.ts'
import { browserLocaleOptions } from '../../apps/web/e2e/support/managed-target.mjs'
import { prepareAdminOrganization } from '../../apps/web/e2e/support/organization-account.ts'
import { preparePasswordAccount } from '../../apps/web/e2e/support/password-account.ts'
import { prepareStaffAccess } from '../../apps/web/e2e/support/product-expectations.ts'
import { sessionAudience } from './session-probe.mjs'
import { invariant, scenarioUrl } from '../lib/lighthouse-plan.mjs'

/** Credentials stay in this process and never enter its result file or console. */
export async function prepareFixture(context, m, scenario, alias) {
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  if (scenario.id === 'login')
    return { page, fixture: { secrets: [] }, url: scenarioUrl(scenario, m) }
  const email = `audit-${randomUUID()}@e2e.amcore.test`
  const subject = await preparePasswordAccount(email, TEST_PASSWORD)
  invariant(/^[a-zA-Z0-9_-]{10,80}$/.test(subject), 'fixture-subject-unproved')
  const organization =
    scenario.id === 'members'
      ? prepareAdminOrganization(subject, `Audit organization ${randomUUID()}`)
      : undefined
  let otherSubject
  if (process.env.AMCORE_AUDIT_ACCEPTANCE === 'true' && scenario.id === 'members') {
    const otherEmail = `audit-other-${randomUUID()}@e2e.amcore.test`
    otherSubject = await preparePasswordAccount(otherEmail, TEST_PASSWORD)
    invariant(otherSubject !== subject, 'negative-subject-unproved')
  }
  if (scenario.scope === 'console') {
    const { setSystemRole } = await import('../../apps/web/e2e/real-stack/admin-helpers.ts')
    setSystemRole(email, 'SUPER_ADMIN')
  }
  const fixture = {
    subject,
    staffHost: Boolean(m.productAdminHost),
    otherSubject,
    email,
    organizationName: organization?.name,
    secrets: [TEST_PASSWORD],
  }
  if (scenario.scope === 'console') {
    fixture.consoleHost = m.consoleTopology === 'host'
    fixture.accessPath = fixture.consoleHost ? '/api/access' : '/api/console/access'
  }
  if (sessionAudience(scenario, fixture) === 'staff')
    prepareStaffAccess(email, organization && { userId: subject, organizationId: organization.id })
  const url = scenarioUrl(scenario, m, { alias, id: organization?.id })
  // Fresh audience context proves actual password/MFA admission, without copying cookies.
  const session = await context.browser().newContext({
    ...browserLocaleOptions(m),
    baseURL: new URL(url).origin,
    proxy: { server: m.relay },
    ignoreHTTPSErrors: m.topology === 'host',
    serviceWorkers: 'block',
  })
  const measured = await session.newPage()
  measured.setDefaultTimeout(15_000)
  await loginViaUi(
    measured,
    email,
    fixture.consoleHost ? { mfa: 'required', surface: 'console' } : undefined
  )
  await context.close()
  return {
    page: measured,
    fixture,
    url,
  }
}
