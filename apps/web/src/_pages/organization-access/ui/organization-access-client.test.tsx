import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'

import { OrganizationAccessClient } from './organization-access-client'

const read = vi.hoisted(() => vi.fn())
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/entities/organization-context', () => ({
  useOrganizationContext: read,
  useOrganizationCreation: () => ({}),
}))
vi.mock('@/features/organization-create', () => ({ OrganizationCreate: () => null }))
vi.mock('@/features/organization-select', () => ({ OrganizationSelect: () => null }))
vi.mock('@/widgets/organization-context-summary', () => ({
  OrganizationContextSummary: () => null,
}))
vi.mock('@/widgets/organization-nav', () => ({ OrganizationSectionNav: () => null }))
vi.mock('@/shared/ui/back-link', () => ({ BackLink: () => null }))
vi.mock('./context-failure', () => ({ OrganizationAccessFailure: () => null }))

function view(status: string, allowed = true, binding = 'session', id = 'one') {
  read.mockReturnValue({
    state: { status },
    data:
      status === 'ready'
        ? { data: { organization: { id }, canManageTeamAccess: allowed } }
        : undefined,
  })
  return (
    <OrganizationAccessClient
      admission={{ binding, actor: { id: 'user', email: 'user@example.test' } }}
      input={{ kind: 'selected', id, locale: 'en' }}
      explicitList={false}
      panel={<input aria-label="draft" />}
      deniedContent={<span>denied</span>}
      pageHref={String}
      contextHref={String}
      listHref="/"
      loginHref="/login"
      dashboardHref="/"
      onReload={vi.fn()}
      onReplace={vi.fn()}
    />
  )
}

it('keeps the same draft hidden through a recheck, never across sessions or organizations', async () => {
  const { rerender } = render(view('pending'))
  expect(screen.queryByLabelText('draft')).toBeNull()
  rerender(view('ready'))
  const field = screen.getByLabelText('draft')
  await userEvent.type(field, 'unfinished')
  rerender(view('pending'))
  expect(field).not.toBeVisible()
  expect(field.closest('[inert]')).not.toBeNull()
  rerender(view('ready'))
  expect(screen.getByLabelText('draft')).toHaveValue('unfinished')
  rerender(view('ready', true, 'next'))
  expect(screen.getByLabelText('draft')).toHaveValue('')
  await userEvent.type(screen.getByLabelText('draft'), 'new')
  rerender(view('ready', true, 'next', 'two'))
  expect(screen.getByLabelText('draft')).toHaveValue('')
})

it.each(['ready', 'denied', 'missing', 'changed', 'error'])(
  'retires old content after %s without access',
  (status) => {
    const { rerender } = render(view('ready'))
    expect(screen.getByLabelText('draft')).toBeVisible()
    rerender(view(status, false))
    expect(screen.queryByLabelText('draft')).toBeNull()
    rerender(view('ready'))
    expect(screen.queryByLabelText('draft')).toBeNull()
  }
)
