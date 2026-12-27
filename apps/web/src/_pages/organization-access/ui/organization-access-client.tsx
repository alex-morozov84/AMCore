'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import type { ProductAccessBootstrap } from '@amcore/shared'
import { RefreshCw } from 'lucide-react'

import {
  type OrganizationContextInput,
  useOrganizationContext,
  useOrganizationCreation,
} from '@/entities/organization-context'
import { OrganizationCreate } from '@/features/organization-create'
import { OrganizationSelect } from '@/features/organization-select'
import { Alert, AlertDescription } from '@/shared/ui/alert'
import { BackLink } from '@/shared/ui/back-link'
import { Button } from '@/shared/ui/button'
import { PageTitle } from '@/shared/ui/page-title'
import { OrganizationContextSummary } from '@/widgets/organization-context-summary'
import { OrganizationSectionNav } from '@/widgets/organization-nav'

import { useAccessNavigation } from '../model/use-access-navigation'

import { OrganizationAccessFailure } from './context-failure'
import { OrganizationAccessSkeleton } from './context-skeleton'

export interface OrganizationAccessClientProps {
  initialOrganizationName?: string
  initialCanManageTeamAccess?: boolean
  panel?: React.ReactNode
  deniedContent?: React.ReactNode
  admission: ProductAccessBootstrap
  input: OrganizationContextInput
  explicitList: boolean
  membersHref?: (id: string) => string
  invitationsHref?: (id: string) => string
  rolesHref?: (id: string) => string
  ownApiKeysHref?: (id: string) => string
  contextHref: (id: string) => string
  pageHref: (page: number) => string
  listHref: string
  loginHref: string
  dashboardHref: string
  onReplace: (href: string) => void
  onReload: () => void
}

export function OrganizationAccessClient(props: OrganizationAccessClientProps) {
  const t = useTranslations('organizationAccess')
  const { admission, input } = props
  const { state, data, refresh, initialPending } = useOrganizationContext(admission.binding, input)
  const creation = useOrganizationCreation(admission, input.kind === 'list')
  const navigation = useAccessNavigation({
    ...props,
    state,
    data,
    refresh,
    blocksAutoOpen: creation.blocksAutoOpen,
  })
  const { heading, selected, list, context, inconsistent, autoOpen } = navigation
  const pending = state.status === 'pending' || autoOpen
  const title = selected
    ? (context?.organization.name ?? (initialPending ? props.initialOrganizationName : undefined))
    : t('title')
  const sectionId = context?.canManageTeamAccess
    ? context.organization.id
    : initialPending && props.initialCanManageTeamAccess && input.kind === 'selected'
      ? input.id
      : undefined
  const refreshDisabled =
    pending || Boolean(state.retryAt) || state.status === 'changed' || state.status === 'missing'

  const section = (
    <section className="space-y-6">
      {selected && <BackLink href={props.listHref}>{t('all')}</BackLink>}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <PageTitle
            ref={heading}
            tabIndex={-1}
            className="break-words text-2xl font-semibold tracking-tight outline-none"
          >
            {title}
          </PageTitle>
          {!selected && <p className="text-muted-foreground">{t('choose')}</p>}
        </div>
        <Button variant="outline" disabled={refreshDisabled} onClick={navigation.refresh}>
          <RefreshCw
            aria-hidden="true"
            className={pending ? 'animate-spin motion-reduce:animate-none' : ''}
          />
          {pending ? t('checking') : t('refresh')}
        </Button>
      </div>
      {sectionId && props.membersHref && (
        <OrganizationSectionNav
          active="overview"
          hrefs={{
            overview: props.contextHref(sectionId),
            members: props.membersHref(sectionId),
            invitations: props.invitationsHref?.(sectionId),
            roles: props.rolesHref?.(sectionId),
          }}
        />
      )}

      <div role="status" aria-live="polite" className="sr-only">
        {pending
          ? selected
            ? t('checking')
            : t('loading')
          : state.status === 'ready'
            ? t('loaded')
            : t('failed')}
      </div>
      <div aria-busy={pending}>
        {pending ? (
          <OrganizationAccessSkeleton selected={selected} />
        ) : state.status !== 'ready' ? (
          <OrganizationAccessFailure
            state={state}
            listHref={props.listHref}
            loginHref={props.loginHref}
            onReload={props.onReload}
          />
        ) : inconsistent ? (
          <Alert>
            <AlertDescription>{t('inconsistent')}</AlertDescription>
          </Alert>
        ) : list ? (
          <div className="space-y-4">
            <OrganizationCreate
              flow={creation}
              onOpen={(id) => props.onReplace(props.contextHref(id))}
            />
            <OrganizationSelect
              list={list}
              contextHref={props.contextHref}
              pageHref={props.pageHref}
              dashboardHref={props.dashboardHref}
            />
          </div>
        ) : context ? (
          <div className="space-y-4">
            <OrganizationContextSummary context={context} email={admission.actor.email} />
          </div>
        ) : null}
      </div>
    </section>
  )
  const overview = state.status === 'denied' && props.deniedContent ? props.deniedContent : section
  if (props.panel == null || input.kind !== 'selected') return overview
  return (
    <>
      <TeamPanel
        key={JSON.stringify([admission.binding, input.id])}
        pending={pending}
        allowed={
          state.status === 'ready' &&
          context?.organization.id === input.id &&
          context.canManageTeamAccess
        }
      >
        {props.panel}
      </TeamPanel>
      {overview}
    </>
  )
}

// Keep drafts through a recheck. Once access fails, require a new server mount.
function TeamPanel({
  pending,
  allowed,
  children,
}: {
  pending: boolean
  allowed: boolean
  children: React.ReactNode
}) {
  const [phase, setPhase] = useState<'initial' | 'shown' | 'retired'>('initial')
  if (phase === 'retired') return null
  if (!pending && !allowed) {
    setPhase('retired')
    return null
  }
  if (phase === 'initial') {
    if (pending) return null
    setPhase('shown')
  }
  return (
    <div hidden={pending} inert={pending}>
      {children}
    </div>
  )
}
