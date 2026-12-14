'use client'

import { useRef } from 'react'
import { useTranslations } from 'next-intl'
import { KeyRound } from 'lucide-react'

import { DropdownMenuItem } from '@/shared/ui/dropdown-menu'
import { RowActionsMenu } from '@/shared/ui/row-actions-menu'
import { Timestamp } from '@/shared/ui/timestamp'

import type { PasskeyEdit, PasskeyEntry } from '../model/change-passkey'

export function PasskeyRow({
  entry,
  scope,
  hasPassword,
  canUseOtherKey,
  onEdit,
}: {
  entry: PasskeyEntry
  scope?: string
  hasPassword: boolean
  canUseOtherKey: boolean
  onEdit: (edit: PasskeyEdit, trigger: HTMLButtonElement | null) => void
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const t = useTranslations('passkeys')
  return (
    <li className="flex items-start gap-3 px-3 py-3 sm:px-4">
      <KeyRound aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="wrap-anywhere font-medium">{entry.name}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span>
            {t.rich('created', {
              date: () => <Timestamp value={entry.createdAt} variant="date" />,
            })}
          </span>
          {entry.lastUsedAt && (
            <span>
              {t.rich('used', {
                date: () => (
                  <Timestamp value={entry.lastUsedAt ?? entry.createdAt} variant="inline" />
                ),
              })}
            </span>
          )}
        </div>
        {scope && <p className="wrap-anywhere text-sm text-muted-foreground">{scope}</p>}
      </div>
      <RowActionsMenu label={t('rowActions', { name: entry.name })} triggerRef={trigger}>
        <DropdownMenuItem
          onClick={() =>
            onEdit({ kind: 'rename', id: entry.id, name: entry.name }, trigger.current)
          }
        >
          {t('rename')}
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          disabled={!hasPassword && !canUseOtherKey}
          onClick={() =>
            onEdit(
              {
                kind: 'revoke',
                id: entry.id,
                name: entry.name,
                password: '',
                endSessions: false,
                method: hasPassword ? 'password' : 'key',
              },
              trigger.current
            )
          }
        >
          {t('revoke')}
        </DropdownMenuItem>
      </RowActionsMenu>
    </li>
  )
}
