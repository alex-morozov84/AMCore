'use client'

import { type ComponentProps, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'

import { useCurrentUser } from '@/entities/user'
import { ChangePasswordForm } from '@/features/auth-change-password'
import { AvatarEditor } from '@/features/avatar-edit'
import type { AuthActionBase } from '@/shared/api/auth-api'
import { Button } from '@/shared/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog'
import { RouteProgressLink } from '@/shared/ui/route-progress-link'

interface ProfileDialogProps {
  actionBase?: AuthActionBase
  loginHref?: string
  signInAgainHref?: string
  forgotPasswordHref?: string
  open: boolean
  onOpenChange: (open: boolean) => void
  finalFocus?: ComponentProps<typeof DialogContent>['finalFocus']
}

/**
 * Controlled profile dialog: read-only name and email plus the avatar editor. It has no trigger
 * of its own (the caller places the opener) and closes itself when the signed-in user changes.
 */
export function ProfileDialog({
  open,
  onOpenChange,
  finalFocus,
  actionBase,
  loginHref,
  signInAgainHref,
  forgotPasswordHref = '/forgot-password',
}: ProfileDialogProps) {
  const t = useTranslations('account')
  const tCommon = useTranslations('common')
  const { data } = useCurrentUser()
  const user = data?.user ?? null
  const [passwordOpen, setPasswordOpen] = useState(false)
  const shownFor = useRef(user?.id)

  useEffect(() => {
    if (shownFor.current !== user?.id) {
      shownFor.current = user?.id
      onOpenChange(false)
    }
  }, [user?.id, onOpenChange])

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setPasswordOpen(false)
        onOpenChange(next)
      }}
    >
      <DialogContent
        closeLabel={tCommon('close')}
        finalFocus={finalFocus}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>{t('profileTitle')}</DialogTitle>
          <DialogDescription>{t('profileDescription')}</DialogDescription>
        </DialogHeader>
        <AvatarEditor />
        <dl className="grid gap-3 text-sm">
          <div>
            <dt className="text-xs text-muted-foreground">{t('nameLabel')}</dt>
            <dd className="break-words">{user?.name || t('noName')}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('emailLabel')}</dt>
            <dd className="break-all">{user?.email}</dd>
          </div>
        </dl>
        {user?.hasPassword === true &&
          (passwordOpen ? (
            <ChangePasswordForm
              idPrefix="profile-password"
              actionBase={actionBase}
              loginHref={loginHref}
              signInAgainHref={signInAgainHref}
              onCancel={() => setPasswordOpen(false)}
            />
          ) : (
            <Button variant="outline" onClick={() => setPasswordOpen(true)}>
              {t('changePassword')}
            </Button>
          ))}
        {user?.hasPassword === false && (
          <Button variant="outline" render={<RouteProgressLink href={forgotPasswordHref} />}>
            {t('createPassword')}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  )
}
