import { productAdminPath } from '@amcore/shared'

import { ForgotPasswordPage } from '@/_pages/auth'
import { passkeysConfigured } from '@/shared/api/bff/passkey-handler'

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ recovery?: string | string[] }>
}) {
  return (
    <ForgotPasswordPage
      accessRecovery={passkeysConfigured() && (await searchParams).recovery === 'access'}
      actionBase="/product-admin/auth"
      loginHref={productAdminPath('/login')}
    />
  )
}
