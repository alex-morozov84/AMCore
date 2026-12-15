'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'
import { useQuery } from '@tanstack/react-query'

import type { QueryOwner } from '@/shared/api/query-session'
import { supportsPasskeys } from '@/shared/lib/passkey-browser'
import { Button, buttonVariants } from '@/shared/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/card'
import { RouteProgressLink } from '@/shared/ui/route-progress-link'

import { passkeyInventory } from '../model/passkey-inventory'

const never = () => false
const subscribe = () => () => undefined
const tabDismissals = new Map<string, number>()
const dismissalMs = 30 * 24 * 60 * 60 * 1000

function dismissalTime(key: string): number {
  try {
    const expiry = Number(localStorage.getItem(key))
    return Number.isFinite(expiry) ? expiry : 0
  } catch {
    return tabDismissals.get(key) ?? 0
  }
}

export function PortalPasskeySuggestion({
  owner,
  dismissFocusId,
}: {
  owner: QueryOwner
  dismissFocusId: string
}) {
  const t = useTranslations('passkeys')
  const key = `amcore:passkey-suggestion:${owner.userId}`
  const canShow = useSyncExternalStore(
    subscribe,
    () => supportsPasskeys() && dismissalTime(key) <= Date.now(),
    never
  )
  const [dismissed, setDismissed] = useState(false)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    // Let the portal session boundary complete its layout check before this optional read.
    const frame = globalThis.requestAnimationFrame(() => setReady(true))
    return () => globalThis.cancelAnimationFrame(frame)
  }, [])
  const inventory = useQuery({
    ...passkeyInventory(owner, '/auth'),
    enabled: ready && canShow && !dismissed,
  })
  const data = inventory.data
  if (
    !canShow ||
    dismissed ||
    inventory.isError ||
    !data?.enabled ||
    !data.hasPassword ||
    !data.emailVerified ||
    data.credentials.length > 0
  )
    return null

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">{t('offerTitle')}</CardTitle>
        <CardDescription>{t('offerDescription')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        <RouteProgressLink className={buttonVariants()} href="/account/security?passkey=add">
          {t('offerSetup')}
        </RouteProgressLink>
        <Button
          type="button"
          variant="outline"
          onClick={(event) => {
            const document = event.currentTarget.ownerDocument
            if (document.activeElement === event.currentTarget)
              document.getElementById(dismissFocusId)?.focus()
            setDismissed(true)
            try {
              localStorage.setItem(key, String(Date.now() + dismissalMs))
            } catch {
              tabDismissals.set(key, Date.now() + dismissalMs)
            }
          }}
        >
          {t('offerDismiss')}
        </Button>
      </CardContent>
    </Card>
  )
}
