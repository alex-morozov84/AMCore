import type { Locale } from 'react-day-picker'
import { enUS, ru } from 'react-day-picker/locale'
import type { CatalogueLocale } from '@amcore/shared'

export const calendarLocales: Record<CatalogueLocale, Locale> = { en: enUS, ru }
