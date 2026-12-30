/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { convertDetectedLanguage } from './languages'

export const SUPPORTED_LANGUAGES = [
  'en',
  'zhCN',
  'fr',
  'ru',
  'ja',
  'vi',
  'zhTW',
] as const

export type InterfaceLanguage = (typeof SUPPORTED_LANGUAGES)[number]

export type TranslationMap = Record<string, string>

type LocaleModule = {
  default: {
    translation: TranslationMap
  }
}

// Each entry is a literal dynamic import so the bundler emits one chunk per
// locale and only the active language is fetched on startup.
export const localeLoaders: Record<
  InterfaceLanguage,
  () => Promise<LocaleModule>
> = {
  en: () => import('./locales/en.json'),
  zhCN: () => import('./locales/zh.json'),
  fr: () => import('./locales/fr.json'),
  ru: () => import('./locales/ru.json'),
  ja: () => import('./locales/ja.json'),
  vi: () => import('./locales/vi.json'),
  zhTW: () => import('./locales/zh-TW.json'),
}

export function isInterfaceLanguage(value: string): value is InterfaceLanguage {
  return (SUPPORTED_LANGUAGES as readonly string[]).includes(value)
}

/**
 * Resolve a stored, browser-detected, or explicitly requested language to one
 * of the bundled interface locales. Chinese variants are mapped onto the
 * project's `zhCN` / `zhTW` codes, regional non-Chinese tags keep their base
 * language (`fr-FR` -> `fr`), and unsupported languages fall back to English.
 */
export function resolveInterfaceLanguage(
  value?: string | null
): InterfaceLanguage {
  if (!value) return 'en'
  const converted = convertDetectedLanguage(value)
  if (isInterfaceLanguage(converted)) return converted
  const normalized = converted.trim().replaceAll('_', '-').toLowerCase()
  if (normalized === 'zhcn') return 'zhCN'
  if (normalized === 'zhtw') return 'zhTW'
  const base = normalized.split('-')[0]
  const match = SUPPORTED_LANGUAGES.find(
    (language) => language.toLowerCase() === base
  )
  return match ?? 'en'
}

export async function loadLocaleTranslation(
  language: InterfaceLanguage
): Promise<TranslationMap> {
  const module = await localeLoaders[language]()
  return module.default.translation
}
