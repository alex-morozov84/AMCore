import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mobilePortalPaths, consoleLoginForPreview } from './mobile-portal-paths.mjs'

const allowed = mobilePortalPaths({
  locales: { enabled: ['en', 'ru'] },
  'admin-console': { alias: 'operations' },
  'product-admin': { alias: 'staff-panel' },
})

test('portal Wi-Fi excludes configured and physical panel paths and dedicated handlers', () => {
  for (const path of [
    '/en/staff-panel/login',
    '/ru/operations',
    '/staff-panel',
    '/ru/admin',
    '/en/manage/organizations',
    '/api/product-admin/auth/browser-context',
    '/api/console/access',
    '/api/operations/access',
    '/ru/%6Danage',
    '/api%2fconsole/access',
    '/en/../manage',
    '/en//manage',
  ])
    assert.equal(allowed(path), false, path)
})

test('portal paths, login, shared portal data and web assets remain available', () => {
  for (const path of [
    '/',
    '/ru/login',
    '/en/account',
    '/api/auth/login',
    '/api/product-access/bootstrap',
    '/sw.js',
    '/_next/static/chunk.js',
    '/en/management-guide',
    '/en/login?returnTo=%2Fen',
  ])
    assert.equal(allowed(path), true, path)
})

test('offer the normal login for a signed-out Console document only', async (t) => {
  const snapshot = await mkdtemp(join(tmpdir(), 'amcore-preview-panel-'))
  t.after(() => rm(snapshot, { recursive: true, force: true }))
  await mkdir(join(snapshot, 'apps/web/src/app/[locale]/ops/(protected)/users'), {
    recursive: true,
  })
  const panel = { alias: 'ops', mode: 'path' }
  const locales = { enabled: ['en', 'ru'] }
  const stand = { snapshot, exercisedSettings: { 'admin-console': panel, locales } }
  const request = {
    url: '/ru/ops/users?search=a',
    method: 'GET',
    headers: { 'sec-fetch-dest': 'document' },
  }
  const login = await consoleLoginForPreview(stand, 'product')
  assert.equal(login(request), '/ru/login')
  for (const url of [
    '/ru/ops/login',
    '/fr/ops/users',
    '/api/console/access',
    '/ru/manage',
    '/ru/admin/users',
    '/ru/ops/unknown',
  ])
    assert.equal(login({ ...request, url }), undefined)
  for (const headers of [
    {},
    { rsc: '1', 'sec-fetch-dest': 'document' },
    { cookie: 'other=a; amcore_session=b', 'sec-fetch-dest': 'document' },
  ])
    assert.equal(login({ ...request, headers }), undefined)
  assert.equal(login({ ...request, method: 'POST' }), undefined)
  panel.mode = 'host'
  locales.enabled = ['en']
  assert.equal(await consoleLoginForPreview(stand, 'product'), undefined)
  const hostLogin = await consoleLoginForPreview(stand, 'console')
  request.url = '/users'
  assert.equal(hostLogin(request), '/login')
  request.headers.cookie = '__Host-amcore_console_session=a'
  assert.equal(hostLogin(request), undefined)
  panel.mode = 'disabled'
  assert.equal(await consoleLoginForPreview(stand, 'product'), undefined)
  assert.equal(await consoleLoginForPreview(stand, 'console'), undefined)
})
