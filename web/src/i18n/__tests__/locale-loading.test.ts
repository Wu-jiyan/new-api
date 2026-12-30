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
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  loadLocaleTranslation,
  localeLoaders,
  resolveInterfaceLanguage,
  SUPPORTED_LANGUAGES,
  type InterfaceLanguage,
} from '../locale-loader'

const STORAGE_KEY = 'i18nextLng'

async function loadFreshI18n(storedLanguage?: string) {
  vi.resetModules()
  window.localStorage.clear()
  if (storedLanguage) {
    window.localStorage.setItem(STORAGE_KEY, storedLanguage)
  }
  const config = await import('../config')
  await config.i18nReady
  return config.default
}

afterEach(() => {
  window.localStorage.clear()
})

describe('dynamic locale loading', () => {
  test.each([
    ['zh-CN', 'zhCN'],
    ['zh-Hant', 'zhTW'],
    ['fr-FR', 'fr'],
    ['en-US', 'en'],
    ['de-DE', 'en'],
    [undefined, 'en'],
  ] as const)('resolves %s to %s', (input, expected) => {
    expect(resolveInterfaceLanguage(input)).toBe(expected)
  })

  test('declares a loader for every supported locale', () => {
    expect(Object.keys(localeLoaders).sort()).toEqual(
      [...SUPPORTED_LANGUAGES].sort()
    )
  })

  test('all seven locale chunks load with the same key set and expected labels', async () => {
    const expectedLabels: Record<InterfaceLanguage, string> = {
      en: 'Change language',
      zhCN: '更改语言',
      zhTW: '更改語言',
      fr: 'Changer de langue',
      ru: 'Изменить язык',
      ja: '言語を変更',
      vi: 'Đổi ngôn ngữ',
    }
    const englishKeys = Object.keys(await loadLocaleTranslation('en')).sort()

    for (const language of SUPPORTED_LANGUAGES) {
      const translation = await loadLocaleTranslation(language)
      expect(Object.keys(translation).sort()).toEqual(englishKeys)
      expect(translation['Change language']).toBe(expectedLabels[language])
    }
  })

  test('startup loads only the detected locale', async () => {
    const i18n = await loadFreshI18n('zhCN')

    expect(i18n.language).toBe('zhCN')
    expect(i18n.resolvedLanguage).toBe('zhCN')
    expect(i18n.t('Change language')).toBe('更改语言')
    expect(i18n.hasResourceBundle('zhCN', 'translation')).toBe(true)
    for (const language of SUPPORTED_LANGUAGES) {
      if (language === 'zhCN') continue
      expect(
        i18n.hasResourceBundle(language, 'translation'),
        `${language} should not be loaded at startup`
      ).toBe(false)
    }
  })

  test('runtime language switch loads the selected locale without loading the rest', async () => {
    const i18n = await loadFreshI18n('zhCN')

    await i18n.changeLanguage('fr')

    expect(i18n.language).toBe('fr')
    expect(i18n.t('Change language')).toBe('Changer de langue')
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('fr')
    expect(i18n.hasResourceBundle('fr', 'translation')).toBe(true)
    for (const language of SUPPORTED_LANGUAGES) {
      if (language === 'zhCN' || language === 'fr') continue
      expect(
        i18n.hasResourceBundle(language, 'translation'),
        `${language} should not be loaded by switching to fr`
      ).toBe(false)
    }
  })

  test('unsupported detected language falls back to the English locale only', async () => {
    const i18n = await loadFreshI18n('de-DE')

    expect(i18n.language).toBe('en')
    expect(i18n.t('Change language')).toBe('Change language')
    expect(i18n.hasResourceBundle('en', 'translation')).toBe(true)
    for (const language of SUPPORTED_LANGUAGES) {
      if (language === 'en') continue
      expect(i18n.hasResourceBundle(language, 'translation')).toBe(false)
    }
  })

  test('missing keys fall back to the English bundle on demand', async () => {
    const i18n = await loadFreshI18n('zhCN')
    // Simulate a key that exists in English but is absent from the active
    // locale while keeping one known Chinese label to prove precedence.
    i18n.removeResourceBundle('zhCN', 'translation')
    i18n.addResourceBundle(
      'zhCN',
      'translation',
      { 'Change language': '更改语言' },
      false,
      true
    )
    expect(i18n.hasResourceBundle('en', 'translation')).toBe(false)

    expect(i18n.t('1 Hour')).toBe('1 Hour')
    await vi.waitFor(() => {
      expect(i18n.t('1 Hour')).toBe('1H')
    })

    expect(i18n.hasResourceBundle('en', 'translation')).toBe(true)
    expect(i18n.t('Change language')).toBe('更改语言')
  })
})
