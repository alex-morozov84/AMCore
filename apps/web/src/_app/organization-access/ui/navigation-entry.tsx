'use client'

import { useTranslations } from 'next-intl'
import { PRODUCT_ADMIN_CONFIG } from '@amcore/shared'
import { Building2Icon, KeyRoundIcon } from 'lucide-react'

import { usePathname } from '@/i18n/navigation'
import { RouteProgressLink } from '@/shared/ui/route-progress-link'
import { SidebarMenuButton, SidebarMenuItem } from '@/shared/ui/sidebar'

import {
  organizationAccessHrefs,
  type OrganizationAccessPlacement,
  organizationAccessPlacement,
} from '../model/placement'

export function OrganizationNavigationEntry({
  placement = organizationAccessPlacement,
  staff = false,
}: { staff?: boolean; placement?: OrganizationAccessPlacement } = {}) {
  const t = useTranslations('organizationAccess')
  const keys = useTranslations('ownApiKeys')
  const trim = (path: string) => path.replace(/\/+$/, '')
  const pathname = trim(usePathname())
  const prefix = '/' + PRODUCT_ADMIN_CONFIG.alias
  const path =
    staff && PRODUCT_ADMIN_CONFIG.mode === 'host' && pathname.startsWith(prefix + '/')
      ? pathname.slice(prefix.length)
      : pathname
  const org = trim(placement.organizationsPath)
  const activeKeys = !!placement.ownApiKeysPath && path === trim(placement.ownApiKeysPath)
  return (
    <>
      <SidebarMenuItem>
        <SidebarMenuButton
          tooltip={t('title')}
          isActive={!activeKeys && (path === org || path.startsWith(org + '/'))}
          render={
            <RouteProgressLink
              href={organizationAccessHrefs(placement).listHref}
              prefetch={false}
            />
          }
        >
          <Building2Icon aria-hidden="true" />
          <span>{t('title')}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
      {placement.ownApiKeysPath && (
        <SidebarMenuItem>
          <SidebarMenuButton
            tooltip={keys('title')}
            isActive={activeKeys}
            render={<RouteProgressLink href={placement.ownApiKeysPath} prefetch={false} />}
          >
            <KeyRoundIcon aria-hidden="true" />
            <span>{keys('title')}</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      )}
    </>
  )
}
