'use client'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { LogOut, Settings, Shield, UserRound } from 'lucide-react'

import { useCurrentUser, UserAvatar } from '@/entities/user'
import { type RequestLogout, useLogout, useRequestedLogout } from '@/features/auth-logout'
import { TimeMenu } from '@/features/time-mode'
import type { AuthActionBase } from '@/shared/api/auth-api'
import { Button } from '@/shared/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu'
import { RouteProgressLink } from '@/shared/ui/route-progress-link'
import { Skeleton } from '@/shared/ui/skeleton'

import { accountActionClass, AccountIdentity } from './account-identity'
import { ProfileDialog } from './ProfileDialog'

/**
 * The signed-in user's menu: avatar and name (email when there is no name) as the trigger, then
 * Profile (opens the profile dialog) and Log out. It is a ready block with no knowledge of the
 * shell: the application places it, a downstream can move, restyle or replace it.
 */
export function AccountMenu({
  settingsHref,
  requestLogout,
  logoutDisabled,
  logoutOptions,
  passwordOptions,
  securityHref = '/account/security',
}: {
  settingsHref?: string
  requestLogout?: RequestLogout
  logoutDisabled?: boolean
  securityHref?: string
  passwordOptions?: {
    actionBase: AuthActionBase
    loginHref: string
    signInAgainHref: string
    forgotPasswordHref: string
  }
  logoutOptions?: { submit(contextSession?: string): Promise<unknown>; loginHref: string }
} = {}) {
  const t = useTranslations('account')
  const tAuth = useTranslations('auth')
  const { data, isPending } = useCurrentUser()
  const logout = useLogout(logoutOptions)
  const request = useRequestedLogout(logoutOptions ? undefined : requestLogout)
  const [profileOpen, setProfileOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const user = data?.user

  // Same footprint as the loaded trigger (the name slot has one fixed width in both), so nothing
  // in the header, the language switcher included, moves when the user arrives.
  if (isPending) return <AccountMenuSkeleton />
  if (!user) return null
  const label = user.name || user.email

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          ref={trigger}
          render={<Button variant="ghost" className="h-auto gap-2 px-2 py-1" />}
          // WCAG 2.5.3: the accessible name starts with the visible text (the user's name or email).
          aria-label={`${label}, ${t('menuLabel')}`}
        >
          <UserAvatar name={user.name} avatarUrl={user.avatarUrl} size="sm" decorative />
          <span className="hidden w-36 truncate text-left text-sm sm:inline-block">{label}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-1rem)]">
          <AccountIdentity name={user.name} email={user.email} />
          {settingsHref ? (
            <DropdownMenuItem
              className={accountActionClass}
              nativeButton={false}
              render={<RouteProgressLink href={settingsHref} />}
            >
              <Settings className="size-4" />
              {t('settings')}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem className={accountActionClass} onClick={() => setProfileOpen(true)}>
              <UserRound className="size-4" />
              {t('profile')}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            className={accountActionClass}
            render={<RouteProgressLink href={securityHref} />}
          >
            <Shield className="size-4" />
            {t('securityLink')}
          </DropdownMenuItem>
          <TimeMenu />
          <DropdownMenuItem
            className={accountActionClass}
            onClick={() => {
              const session = data?.contextSession
              if (!request) logout.mutate(session)
              else if (session) void request(() => logout.mutate(session), session)
            }}
            disabled={logout.isPending || (!!request && (logoutDisabled || !data?.contextSession))}
          >
            <LogOut className="size-4" />
            {tAuth('logout')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {!settingsHref && (
        <ProfileDialog
          open={profileOpen}
          onOpenChange={setProfileOpen}
          finalFocus={trigger}
          {...passwordOptions}
        />
      )}
    </>
  )
}

function AccountMenuSkeleton() {
  return (
    <div aria-hidden="true" className="flex items-center gap-2 px-2 py-1">
      <Skeleton className="size-8 rounded-full" />
      <Skeleton className="hidden h-4 w-36 sm:block" />
    </div>
  )
}
