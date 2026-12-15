import { queryOptions } from '@tanstack/react-query'

import { apiClient } from '@/shared/api/http-client'
import { personalKey, type QueryOwner } from '@/shared/api/query-session'

import type { PasskeyList } from './change-passkey'

export type PasskeySettingsBase = '/auth' | '/product-admin/auth' | '/console/auth'

export function passkeyInventory(owner: QueryOwner, base: PasskeySettingsBase) {
  return queryOptions({
    queryKey: [...personalKey(owner), 'passkeys', base] as const,
    queryFn: ({ signal }) =>
      apiClient.post<PasskeyList>(
        `${base}/passkeys`,
        { action: 'list' },
        { headers: { 'x-amcore-context-session': owner.contextSession }, signal }
      ),
    retry: false,
  })
}
