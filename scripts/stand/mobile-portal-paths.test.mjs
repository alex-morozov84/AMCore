import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mobilePortalPaths } from './mobile-portal-paths.mjs'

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
