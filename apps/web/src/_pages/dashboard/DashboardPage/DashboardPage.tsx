import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'

interface DashboardPageProps {
  userName?: string | null
  children?: ReactNode
}

export function DashboardPage({ userName, children }: DashboardPageProps) {
  const t = useTranslations('dashboard')

  return (
    <div className="space-y-4">
      <h1 id="portal-dashboard-title" tabIndex={-1} className="text-2xl font-bold">
        {userName ? t('welcomeNamed', { name: userName }) : t('welcome')}
      </h1>
      <p className="text-muted-foreground">{t('starterNotice')}</p>
      {children}
    </div>
  )
}
