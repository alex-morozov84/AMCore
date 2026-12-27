import { expect, it, vi } from 'vitest'

import { OrganizationAccessMount } from './mount'

const read = vi.hoisted(() => vi.fn())
vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('not found')
  },
}))
vi.mock('@/entities/organization-context/index.server', () => ({ readOrganizationContext: read }))
vi.mock('@/shared/api/bff/dal', () => ({ redirectToLogin: vi.fn() }))
vi.mock('../model/admission.server', () => ({
  safeOrganizationAdmission: async () => ({ binding: 'session' }),
}))
vi.mock('./mount-client', () => ({ OrganizationAccessClientMount: vi.fn() }))
vi.mock('@/i18n/client-message-boundary', () => ({ ClientMessages: vi.fn() }))

it('only invokes the product renderer for the authorized organization and session', async () => {
  const renderPanel = vi.fn(() => 'private')
  const mount = (id?: string) =>
    OrganizationAccessMount({ id, renderPanel, searchParams: Promise.resolve({}) })
  const context = (id: string, allowed: boolean) =>
    read.mockResolvedValueOnce({ data: { organization: { id }, canManageTeamAccess: allowed } })
  await mount()
  await expect(mount('bad/id')).rejects.toThrow('not found')
  expect(read).not.toHaveBeenCalled()
  context('other', true)
  await expect(mount('one')).rejects.toThrow('not found')
  context('one', false)
  await mount('one')
  expect(renderPanel).not.toHaveBeenCalled()
  context('one', true)
  await mount('one')
  expect(read).toHaveBeenLastCalledWith(
    'one',
    expect.objectContaining({ expectedSession: 'session' })
  )
  expect(renderPanel).toHaveBeenCalledExactlyOnceWith({
    organizationId: 'one',
    expectedSession: 'session',
  })
})
