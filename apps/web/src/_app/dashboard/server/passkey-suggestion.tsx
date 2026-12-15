import { cookies } from 'next/headers'
import type { UserResponse } from '@amcore/shared'

import { PortalPasskeySuggestion } from '@/features/passkey-settings'
import { ClientMessages } from '@/i18n/client-message-boundary'
import { contextSessionBinding } from '@/shared/api/bff/context-session'
import { getOptionalSessionEntry } from '@/shared/api/bff/dal'
import { passkeysConfigured } from '@/shared/api/bff/passkey-handler'
import { SESSION_COOKIE_NAME } from '@/shared/api/bff/session-cookie'

import 'server-only'

export async function PortalPasskeySuggestionMount({
  user,
  dismissFocusId = 'portal-dashboard-title',
}: {
  user: UserResponse
  dismissFocusId?: string
}) {
  if (!passkeysConfigured() || !user.emailVerified) return null
  const entry = await getOptionalSessionEntry('product-data')
  if (!entry?.passwordSignIn || entry.userSnapshot.id !== user.id) return null
  const cookie = (await cookies()).get(SESSION_COOKIE_NAME)?.value
  if (!cookie) return null

  return (
    <ClientMessages namespaces={['passkeys']}>
      <PortalPasskeySuggestion
        key={user.id}
        dismissFocusId={dismissFocusId}
        owner={{ userId: user.id, contextSession: contextSessionBinding(cookie, entry) }}
      />
    </ClientMessages>
  )
}
