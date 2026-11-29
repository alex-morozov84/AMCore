import type { CatalogueLocale } from '@amcore/shared'

type Copy = Record<CatalogueLocale, { title: string; body: string }>

export const backupCodesChangedCopy: Copy = {
  en: {
    title: 'New backup codes generated',
    body: 'New backup codes were generated. Previous unused codes no longer work. If this was not you, reset your password and contact your deployment operator.',
  },
  ru: {
    title: 'Создан новый набор резервных кодов',
    body: 'Создан новый набор резервных кодов. Старые неиспользованные коды больше не работают. Если это были не вы, сбросьте пароль и обратитесь к администратору вашей системы.',
  },
}

export const backupCodeUsedCopy: Copy = {
  en: {
    title: 'A backup code was used',
    body: 'A backup code was used to confirm your identity. If this was not you, reset your password and contact your deployment operator.',
  },
  ru: {
    title: 'Использован резервный код',
    body: 'Резервный код использован для подтверждения вашей личности. Если это были не вы, сбросьте пароль и обратитесь к администратору вашей системы.',
  },
}

export const factorChangedCopy = (enrolled: boolean): Copy => ({
  en: {
    title: enrolled ? 'Authenticator app connected' : 'Authenticator app replaced',
    body: 'An authenticator app was connected to your account. If this was not you, reset your password and contact your deployment operator.',
  },
  ru: {
    title: enrolled ? 'Защита входа подключена' : 'Приложение для кодов заменено',
    body: 'К вашему аккаунту подключили приложение для кодов. Если это были не вы, сбросьте пароль и обратитесь к администратору вашей системы.',
  },
})

export const recoveryStartedCopy: Copy = {
  en: {
    title: 'Account recovery started',
    body: 'Your deployment operator reset your sign-in protection. Your previous authenticator and backup codes no longer work. Contact your deployment operator if you did not request recovery.',
  },
  ru: {
    title: 'Начато восстановление доступа',
    body: 'Администратор развёртывания сбросил защиту вашего входа. Прежнее приложение и резервные коды больше не работают. Если вы не запрашивали восстановление, свяжитесь с администратором вашей системы.',
  },
}

export const passwordChangedEmailCopy = (changedAt: string): Copy => ({
  en: {
    title: 'Your password was changed',
    body: `Your account password was successfully changed on ${changedAt}. For your security, all active sessions were signed out. If you did not make this change, reset your password immediately and contact support.`,
  },
  ru: {
    title: 'Ваш пароль был изменён',
    body: `Пароль вашего аккаунта был успешно изменён ${changedAt}. В целях безопасности все активные сессии завершены. Если это были не вы, немедленно смените пароль и свяжитесь с поддержкой.`,
  },
})

export const passwordChangedCopy: Copy = {
  en: { title: 'Password changed', body: 'Your account password was changed.' },
  ru: { title: 'Пароль изменён', body: 'Пароль вашего аккаунта был изменён.' },
}

export const profileUpdatedCopy = (count: number): Copy => ({
  en: { title: 'Profile updated', body: `You updated ${count} profile field(s).` },
  ru: { title: 'Профиль обновлён', body: `Вы изменили полей профиля: ${count}.` },
})

export const telegramLinkedCopy: Copy = {
  en: { title: 'Telegram linked', body: 'Your Telegram account is now linked to AMCore.' },
  ru: { title: 'Telegram подключён', body: 'Ваш аккаунт Telegram подключён к AMCore.' },
}
