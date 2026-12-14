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

const schema = z
  .object({
    change: z.enum(['added', 'revoked', 'recovered']),
    endSessions: z.boolean(),
  })
  .strict()
type Payload = z.infer<typeof schema>

const titles = {
  en: {
    added: 'Passkey added',
    revoked: 'Passkey revoked',
    recovered: 'Passkeys replaced during recovery',
  },
  ru: {
    added: 'Ключ доступа добавлен',
    revoked: 'Ключ доступа отозван',
    recovered: 'Ключи доступа отозваны при восстановлении',
  },
} satisfies Record<CatalogueLocale, Record<Payload['change'], string>>

function content(payload: Payload, locale: CatalogueLocale): RenderedNotificationContent {
  const title = titles[locale][payload.change]
  const body = payload.endSessions
    ? locale === 'ru'
      ? 'Активные сессии аккаунта завершены.'
      : 'Your active sessions were ended.'
    : locale === 'ru'
      ? 'Проверьте ключи в настройках безопасности аккаунта.'
      : 'Review your passkeys in account security.'
  return { title, body }
}

export const accountPasskeyChangedDefinition: NotificationDefinition<Payload> = {
  type: 'account.passkey_changed',
  category: NotificationCategory.SECURITY,
  schemaVersion: 1,
  contentClass: NotificationContentClass.SENSITIVE,
  supportedChannels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
  defaultChannels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
  mandatoryChannels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
  externalModeByChannel: { [NotificationChannel.EMAIL]: 'detailed' },
  payloadSchema: schema,
  safePayload: (payload) => payload,
  action: () => ({ route: 'account.security' }),
  renderInApp: content,
  projectExternal: (_channel, payload) => payload,
  renderExternal: { email: (projection, locale) => content(schema.parse(projection), locale) },
}
