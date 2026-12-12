'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useQueryClient } from '@tanstack/react-query'

import { AVATAR_LIMITS, useAvatarEditor, UserAvatar } from '@/entities/user'
import { captureQuerySession, isCurrentQuerySession } from '@/shared/api/query-session'
import { Alert, AlertDescription } from '@/shared/ui/alert'
import { ApiErrorAlert } from '@/shared/ui/api-error-alert'
import { Button } from '@/shared/ui/button'
import { ConfirmDialog } from '@/shared/ui/confirm-dialog'
import { FilePicker, type FileRejection } from '@/shared/ui/file-picker'

const avatarImagePolicy = {
  sourceBytes: 24 * 1024 * 1024,
  sourcePixels: 40_000_000,
  sourceEdge: 8000,
  maxPixels: 8_000_000,
  maxEdge: 8000,
  targetEdge: 1600,
}

/**
 * Ready avatar editing block: the current photo, a file picker, and a confirmed removal. It is
 * editable JSX over the headless `useAvatarEditor`; a different UI can use the same hook.
 */
export function AvatarEditor({ className }: { className?: string }) {
  const t = useTranslations('account.avatar')
  const editor = useAvatarEditor()
  const client = useQueryClient()
  const [localError, setLocalError] = useState<FileRejection | null>(null)
  const [preparing, setPreparing] = useState(false)
  const busy = preparing || editor.isPending
  const [confirmOpen, setConfirmOpen] = useState(false)
  const name = editor.user?.name ?? editor.user?.email ?? null
  const outcome = editor.outcome
  const message =
    localError === 'count'
      ? 'onePhoto'
      : localError === 'failed'
        ? 'unknown'
        : (localError ?? (outcome ? messageKeyFor(outcome) : null))
  function begin() {
    const session = captureQuerySession(client)
    return () => isCurrentQuerySession(client, session)
  }

  return (
    <div className={className}>
      <div className="flex items-center gap-4">
        <UserAvatar name={name} avatarUrl={editor.avatarUrl} size="xl" />
        <div className="flex flex-col items-start gap-2">
          <div className="flex flex-wrap gap-2">
            <FilePicker
              label={editor.avatarUrl ? t('change') : t('choose')}
              inputLabel={t('photoLabel')}
              camera="user"
              maxFiles={1}
              accept={AVATAR_LIMITS.mimeTypes}
              maxBytes={AVATAR_LIMITS.maxBytes}
              prepareImage={avatarImagePolicy}
              disabled={editor.isPending}
              onStart={begin}
              onPreparing={(value) => {
                setPreparing(value)
                if (value) {
                  setLocalError(null)
                  editor.reset()
                }
              }}
              onReject={setLocalError}
              onFiles={async ([file]) => {
                await editor.upload(file)
              }}
            />
            {editor.avatarUrl && (
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => setConfirmOpen(true)}
              >
                {t('remove')}
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">{t('hint')}</p>
          <p className="hidden text-xs text-muted-foreground pointer-fine:block">{t('dropHint')}</p>
        </div>
      </div>
      <div role="status" aria-live="polite" className="mt-3 text-sm text-muted-foreground">
        {preparing && t('preparing')}
        {editor.isPending && (editor.action === 'remove' ? t('removing') : t('uploading'))}
        {!localError &&
          outcome?.kind === 'committed' &&
          (editor.action === 'remove' ? t('removed') : t('uploaded'))}
      </div>
      {message === 'other' ? (
        <ApiErrorAlert error={editor.error} className="mt-3" />
      ) : message ? (
        <Alert variant="destructive" className="mt-3">
          <AlertDescription>{t(message)}</AlertDescription>
        </Alert>
      ) : null}
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('removeTitle')}
        description={t('removeDescription')}
        confirmLabel={t('removeConfirm')}
        cancelLabel={t('cancel')}
        variant="destructive"
        onConfirm={() => {
          setLocalError(null)
          void editor.remove()
        }}
      />
    </div>
  )
}

type MessageKey = 'tooLarge' | 'invalidType' | 'busy' | 'unknown' | 'other'

function messageKeyFor(outcome: NonNullable<ReturnType<typeof useAvatarEditor>['outcome']>) {
  switch (outcome.kind) {
    case 'rejected':
      return outcome.reason === 'too_large'
        ? 'tooLarge'
        : outcome.reason === 'invalid_type'
          ? 'invalidType'
          : ('other' as MessageKey)
    case 'busy':
      return 'busy' as MessageKey
    case 'unknown':
      return 'unknown' as MessageKey
    default:
      return null
  }
}
