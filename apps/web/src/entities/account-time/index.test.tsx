import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { apiClient } from '@/shared/api/http-client'

import { AccountTime } from './index'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
afterEach(() => vi.restoreAllMocks())

it.each([null, { userId: 'one', contextSession: 'a'.repeat(64) }])(
  'keeps invitation consent available with a UTC notice when the setting is unavailable (%o)',
  async (owner) => {
    const read = vi.spyOn(apiClient, 'get').mockRejectedValue(new Error('offline'))
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AccountTime source="invite" owner={owner}>
          <button type="button">Consent</button>
        </AccountTime>
      </QueryClientProvider>
    )
    expect(await screen.findByRole('status')).toHaveTextContent('timeFallback')
    expect(screen.getByRole('button')).toBeEnabled()
    expect(read).toHaveBeenCalledTimes(owner ? 1 : 0)
  }
)
