'use client'

import { useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { useTranslations } from 'next-intl'
import { type MfaProof, type MfaStepUpPending } from '@amcore/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { apiClient } from '@/shared/api/http-client'
import { type QueryOwner } from '@/shared/api/query-session'
import { supportsPasskeys } from '@/shared/lib/passkey-browser'
import { ApiErrorAlert } from '@/shared/ui/api-error-alert'
import { Button } from '@/shared/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/shared/ui/card'
import { RouteProgressLink } from '@/shared/ui/route-progress-link'
import { Skeleton } from '@/shared/ui/skeleton'

import { changePasskey, type PasskeyEdit, type PasskeyRegistration } from '../model/change-passkey'
import { passkeyInventory, type PasskeySettingsBase } from '../model/passkey-inventory'

import { PasskeyRow } from './passkey-row'
const PasskeySettingsDialog = dynamic(() =>
  import('./passkey-settings-dialog').then((module) => module.PasskeySettingsDialog)
)

export function PasskeySettings({
  base,
  owner,
  loginHref,
  recoveryHref,
  verifyHref,
  openSetup = false,
}: {
  base: PasskeySettingsBase
  owner: QueryOwner
  loginHref: string
  recoveryHref?: string
  verifyHref?: string
  openSetup?: boolean
}) {
  const t = useTranslations('passkeys')
  const common = useTranslations('common')
  const queryClient = useQueryClient()
  const addButton = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const [edit, setDialog] = useState<PasskeyEdit | null | undefined>()
  const [registration, setRegistration] = useState<PasskeyRegistration | null>(null)
  const [flow, setFlow] = useState<MfaStepUpPending | null>(null)
  const [proofErrorAt, setProofErrorAt] = useState(0)
  const [confirmed, setConfirmed] = useState(false)
  const [notice, setNotice] = useState<PasskeyEdit['kind'] | null>(null)
  const inventory = passkeyInventory(owner, base)
  const key = inventory.queryKey
  const headers = { 'x-amcore-context-session': owner.contextSession }
  const post = <Result,>(action: string, input?: unknown) =>
    apiClient.post<Result>(`${base}/passkeys`, { action, input }, { headers })
  const verify = useMutation({
    retry: false,
    mutationFn: (proof: MfaProof | null) =>
      post<MfaStepUpPending | undefined>('stepUpProof', {
        flowBinding: flow?.flowBinding,
        operationId: crypto.randomUUID(),
        ...(proof && { proof }),
      }),
    onError: () => setProofErrorAt(Date.now()),
    onSuccess: (next) => {
      if (next && !next.requiredProofs.includes('password')) setFlow(next)
      else {
        setFlow(null)
        setConfirmed(!next)
        mutate.reset()
      }
    },
  })
  const list = useQuery(inventory)
  const mutate = useMutation({
    retry: false,
    gcTime: 0,
    mutationFn: (command: PasskeyEdit) => changePasskey(post, command, registration),
    onSuccess: (prepared, command) => {
      if (prepared && 'flowBinding' in prepared) {
        setDialog({ ...command, ...('password' in command && { password: '' }) })
        setFlow(prepared)
        return
      }
      if (prepared && command.kind === 'add') {
        setRegistration(prepared)
        setDialog({ ...command, password: '' })
        return
      }
      if (command.kind === 'revoke') trigger.current = addButton.current
      setRegistration(null)
      setDialog(null)
      setNotice(command.kind)
      if (command.kind === 'revoke' && command.endSessions) {
        window.location.assign(loginHref)
        return
      }
      void queryClient.invalidateQueries({ queryKey: key })
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: key })
    },
  })
  const data = list.data
  if (!list.isPending && !list.error && !data?.enabled && !data?.credentials.length) return null

  const currentKeys = data?.credentials.filter(({ rpId }) => data.currentRpId === rpId) ?? []
  const supported = supportsPasskeys()
  const canUseKey = (excluding?: string) =>
    supported && currentKeys.some(({ id }) => id !== excluding)
  const open = (edit: PasskeyEdit, from: HTMLButtonElement | null) => {
    trigger.current = from
    mutate.reset()
    setRegistration(null)
    setDialog(edit)
    setFlow(null)
    setConfirmed(false)
    verify.reset()
  }
  const atLimit = !!data && data.credentials.length >= data.limit
  const canAdd =
    data?.enabled &&
    data.emailVerified &&
    !atLimit &&
    supported &&
    (data.hasPassword || canUseKey())
  const add: PasskeyEdit = {
    kind: 'add',
    name: '',
    password: '',
    method: data?.hasPassword ? 'password' : 'key',
  }
  const dialog = edit === undefined && openSetup && canAdd && !data.credentials.length ? add : edit
  return (
    <Card>
      <CardHeader className="items-center has-data-[slot=card-action]:grid-cols-1 sm:has-data-[slot=card-action]:grid-cols-[1fr_auto]">
        <CardTitle ref={heading} tabIndex={-1} as="h2">
          {t(data?.enabled ? 'title' : 'managementTitle')}
        </CardTitle>
        {data?.enabled && (
          <CardDescription className="sm:col-span-full">{t('summary')}</CardDescription>
        )}
        {canAdd && (
          <CardAction className="col-start-1 row-span-1 row-start-3 self-center justify-self-start sm:col-start-2 sm:row-start-1 sm:justify-self-end">
            <Button ref={addButton} onClick={(event) => open(add, event.currentTarget)}>
              {t('add')}
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {list.isPending && (
          <div role="status" aria-busy="true">
            <span className="sr-only">{common('loading')}</span>
            <Skeleton className="h-16 w-full" />
          </div>
        )}
        {list.error && (
          <div className="space-y-2">
            <ApiErrorAlert error={list.error} />
            <Button
              type="button"
              variant="outline"
              disabled={list.isFetching}
              onClick={() => void list.refetch()}
            >
              {t('reload')}
            </Button>
          </div>
        )}
        {data?.enabled === false && <p>{t('disabled')}</p>}
        {data?.enabled && !data.emailVerified && (
          <p>
            {t('verifyEmail')}
            {verifyHref && (
              <>
                {' '}
                <RouteProgressLink className="underline" href={verifyHref}>
                  {t('sendVerification')}
                </RouteProgressLink>
              </>
            )}
          </p>
        )}
        {data?.enabled && atLimit && <p>{t('keyLimit', { count: data.limit })}</p>}
        {data?.enabled && !supported && <p>{t('setupUnsupported')}</p>}
        {data?.credentials.some(
          (entry) =>
            !data.hasPassword &&
            (!canUseKey(entry.id) ||
              !data.credentials.some((other) => other.id !== entry.id && other.rpId === entry.rpId))
        ) && <p>{t(data.enabled ? 'keepAccess' : 'recoverToRevoke')}</p>}
        {data?.credentials.length === 0 && <p className="text-muted-foreground">{t('empty')}</p>}
        {!!data?.credentials.length && (
          <ul className="divide-y rounded-md border">
            {data.credentials.map((entry) => (
              <PasskeyRow
                key={entry.id}
                entry={entry}
                scope={
                  entry.rpId !== data.currentRpId
                    ? t('siteScope', { site: entry.rpId })
                    : currentKeys.length !== data.credentials.length
                      ? t('currentSite')
                      : undefined
                }
                hasPassword={data.hasPassword}
                canUseOtherKey={
                  canUseKey(entry.id) &&
                  data.credentials.some(
                    (other) => other.id !== entry.id && other.rpId === entry.rpId
                  )
                }
                onEdit={open}
              />
            ))}
          </ul>
        )}
        {notice && (
          <p role="status">
            {t(
              {
                add: 'addedNotice',
                rename: 'renamedNotice',
                revoke: 'revokedNotice',
                password: 'checkEmail',
              }[notice] as 'addedNotice' | 'renamedNotice' | 'revokedNotice' | 'checkEmail'
            )}
          </p>
        )}
        {data?.enabled && !data.hasPassword && canUseKey() && (
          <Button
            variant="outline"
            onClick={(event) => open({ kind: 'password' }, event.currentTarget)}
          >
            {t('setPassword')}
          </Button>
        )}
        {data && !data.hasPassword && !canUseKey() && recoveryHref && (
          <RouteProgressLink className="underline underline-offset-4" href={recoveryHref}>
            {t('recoverAccount')}
          </RouteProgressLink>
        )}
        {dialog && (
          <PasskeySettingsDialog
            value={dialog}
            readyToCreate={registration !== null}
            pending={mutate.isPending}
            error={flow ? verify.error : mutate.error}
            flow={flow}
            confirmed={confirmed}
            proofPending={verify.isPending}
            proofErrorAt={proofErrorAt}
            onProof={(proof) => verify.mutate(proof)}
            canUseKey={canUseKey(dialog.kind === 'revoke' ? dialog.id : undefined)}
            hasPassword={!!data?.hasPassword}
            finalFocus={() => trigger.current ?? addButton.current ?? heading.current}
            onChange={(value) => {
              if (mutate.error) mutate.reset()
              setDialog(value)
            }}
            onRestart={() => {
              mutate.reset()
              verify.reset()
              setRegistration(null)
              setFlow(null)
              setConfirmed(false)
            }}
            onClose={() => {
              mutate.reset()
              setRegistration(null)
              setDialog(null)
              setFlow(null)
              setConfirmed(false)
              verify.reset()
            }}
            onSave={(command) => mutate.mutate(command)}
          />
        )}
      </CardContent>
    </Card>
  )
}
