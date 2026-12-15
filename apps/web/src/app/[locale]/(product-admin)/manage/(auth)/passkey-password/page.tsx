import { setRequestLocale } from 'next-intl/server'

import { PasskeyMailPage } from '@/_app/account-security'
import { resolveLocaleParam } from '@/i18n/params'

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ token?: string | string[] }>
}) {
  setRequestLocale(await resolveLocaleParam(params))
  const { token } = await searchParams
  return (
    <PasskeyMailPage
      token={typeof token === 'string' ? token : undefined}
      purpose="firstPassword"
      frontend="admin"
    />
  )
}
