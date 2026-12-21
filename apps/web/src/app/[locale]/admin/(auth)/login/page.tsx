import { notFound } from 'next/navigation'
import { setRequestLocale } from 'next-intl/server'

import { ConsoleLoginPage } from '@/_pages/console/ConsoleLoginPage'
import { resolveLocaleParam } from '@/i18n/params'
import { ADMIN_CONSOLE_CONFIG } from '@/shared/lib/admin-console-topology'
import { requireConsoleEnabled } from '@/shared/lib/console-host-guard'

export const dynamic = 'force-dynamic'

export default async function ConsoleLogin({ params }: { params: Promise<{ locale: string }> }) {
  requireConsoleEnabled()
  if (ADMIN_CONSOLE_CONFIG.mode !== 'host') notFound()
  setRequestLocale(await resolveLocaleParam(params))
  return <ConsoleLoginPage />
}
