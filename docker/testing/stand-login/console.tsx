import { setRequestLocale } from 'next-intl/server'

import Login from '@/_app/stand-login'
import { requireConsoleEnabled } from '@/shared/lib/console-host-guard'

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  requireConsoleEnabled()
  setRequestLocale((await params).locale)
  return <Login />
}
