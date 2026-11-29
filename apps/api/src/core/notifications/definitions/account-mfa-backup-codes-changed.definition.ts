import { z } from 'zod'

import type { CatalogueLocale } from '@amcore/shared'

import {
  NotificationCategory,
  NotificationChannel,
  NotificationContentClass,
} from '../notification.constants.js'
import type {
  NotificationDefinition,
  RenderedNotificationContent,
} from '../notification-definition.types.js'

import { backupCodesChangedCopy } from './account-notification-copy.js'

const payloadSchema = z.object({ changedAt: z.iso.datetime() }).strict()
type Payload = z.infer<typeof payloadSchema>
function content(locale: CatalogueLocale): RenderedNotificationContent {
  return backupCodesChangedCopy[locale]
}

/** Only the event time is durable; no code, factor seed, token or session credential. */
export const accountMfaBackupCodesChangedDefinition: NotificationDefinition<Payload> = {
  type: 'account.mfa_backup_codes_changed',
  category: NotificationCategory.SECURITY,
  schemaVersion: 1,
  contentClass: NotificationContentClass.SENSITIVE,
  supportedChannels: [
    NotificationChannel.IN_APP,
    NotificationChannel.EMAIL,
    NotificationChannel.TELEGRAM,
  ],
  defaultChannels: [
    NotificationChannel.IN_APP,
    NotificationChannel.EMAIL,
    NotificationChannel.TELEGRAM,
  ],
  mandatoryChannels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
  externalModeByChannel: { [NotificationChannel.EMAIL]: 'detailed' },
  payloadSchema,
  safePayload: (payload) => ({ changedAt: payload.changedAt }),
  action: () => ({ route: 'account.security' }),
  renderInApp: (_payload, locale) => content(locale),
  projectExternal: (_channel, payload) => ({ changedAt: payload.changedAt }),
  renderExternal: { email: (_projection, locale) => content(locale) },
}
