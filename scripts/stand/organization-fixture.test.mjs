import assert from 'node:assert/strict'
import { test } from 'node:test'
import { verifyPreviewOrganization } from './organization-fixture.mjs'

for (const staff of ['https://portal.test/ru/manage', 'https://staff.test/en']) {
  test('preview checks the selected organization and session on ' + staff, async () => {
    const target = staff + '/organizations/saved'
    const context = new URL('/api/product-access/organizations/saved/context', staff)
    const organization = { id: 'saved', name: 'Shared name' }
    const body = { binding: 'current', data: { organization } }
    const response = {
      url: () => context.href,
      request: () => ({
        method: () => 'GET',
        headerValue: (key) => (key === 'x-amcore-context-session' ? 'current' : null),
      }),
      ok: () => true,
      json: () => body,
    }
    const page = {
      waitForResponse(matches) {
        assert.ok(matches(response))
        return response
      },
      goto(url) {
        assert.equal(url, target)
        return { ok: () => true }
      },
      url: () => target,
    }
    const verify = () => verifyPreviewOrganization(page, staff, 'saved')
    await verify()
    organization.id = 'namesake'
    await assert.rejects(verify, /organization or session changed/)
    organization.id = 'saved'
    body.binding = 'previous'
    await assert.rejects(verify, /organization or session changed/)
    page.url = () => staff + '/login'
    await assert.rejects(verify, /access not proved/)
  })
}
