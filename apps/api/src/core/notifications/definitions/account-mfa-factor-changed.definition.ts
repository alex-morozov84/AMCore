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

import { factorChangedCopy, recoveryStartedCopy } from './account-notification-copy.js'

const payloadSchema = z
  .object({
    change: z.enum(['enrolled', 'replaced', 'recovery_started']),
    changedAt: z.iso.datetime(),
  })
  .strict()
type Payload = z.infer<typeof payloadSchema>
function content(payload: Payload, locale: CatalogueLocale): RenderedNotificationContent {
  if (payload.change === 'recovery_started') return recoveryStartedCopy[locale]
  return factorChangedCopy(payload.change === 'enrolled')[locale]
}

/** Security intent contains no seed, code, token or continuation. */
export const accountMfaFactorChangedDefinition: NotificationDefinition<Payload> = {
  type: 'account.mfa_factor_changed',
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
  safePayload: (payload) => ({ change: payload.change, changedAt: payload.changedAt }),
  action: () => ({ route: 'account.security' }),
  renderInApp: (payload, locale) => content(payload, locale),
  projectExternal: (_channel, payload) => ({
    change: payload.change,
    changedAt: payload.changedAt,
  }),
  renderExternal: {
    email: (projection, locale) => content(payloadSchema.parse(projection), locale),
  },
}
