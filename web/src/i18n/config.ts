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
import i18n, { type Callback } from 'i18next'
import LanguageDetector, {
  type DetectorOptions,
} from 'i18next-browser-languagedetector'
import { initReactI18next } from 'react-i18next'

import { convertDetectedLanguage } from './languages'
import {
  loadLocaleTranslation,
  resolveInterfaceLanguage,
  SUPPORTED_LANGUAGES,
  type InterfaceLanguage,
  type TranslationMap,
} from './locale-loader'

const DETECTION_OPTIONS: DetectorOptions = {
  order: ['localStorage', 'navigator'],
  caches: ['localStorage'],
  // Browsers report `zh-CN`/`zh-TW`/`zh`; map them onto our `zhCN`/`zhTW`
  // codes (non-Chinese codes pass through for normal supportedLngs matching).
  convertDetectedLanguage,
}

const manualDetector = new LanguageDetector(undefined, DETECTION_OPTIONS)

let englishFallbackRequest: Promise<void> | null = null

/**
 * English is a lazily loaded fallback: it is fetched only when a key is missing
 * from the active locale (or when the active locale chunk itself fails). Once
 * added, i18next's normal `fallbackLng: 'en'` lookup resolves the key on the
 * next translation pass, and subscribers re-render via `languageChanged`.
 */
function ensureEnglishFallback(): Promise<void> {
  if (i18n.hasResourceBundle('en', 'translation')) return Promise.resolve()
  if (!englishFallbackRequest) {
    englishFallbackRequest = loadLocaleTranslation('en')
      .then((translation) => {
        i18n.addResourceBundle('en', 'translation', translation, false, true)
        if (i18n.language && i18n.language !== 'en') {
          setTimeout(() => {
            i18n.emit('languageChanged', i18n.language)
          }, 0)
        }
      })
      .catch((error: unknown) => {
        englishFallbackRequest = null
        if (import.meta.env.DEV) {
          // eslint-disable-next-line no-console
          console.warn('[i18n] Failed to load English fallback', error)
        }
      })
  }
  return englishFallbackRequest
}

function detectedLanguage(): string | undefined {
  const detected = manualDetector.detect()
  return Array.isArray(detected) ? detected[0] : detected
}

function installDynamicLanguageLoader() {
  const baseChangeLanguage = i18n.changeLanguage.bind(i18n)

  i18n.changeLanguage = async (
    lng?: string,
    callback?: Callback
  ): Promise<Awaited<ReturnType<typeof baseChangeLanguage>>> => {
    const requested = lng === undefined || lng === '' ? detectedLanguage() : lng
    let target: InterfaceLanguage = resolveInterfaceLanguage(requested)

    if (!i18n.hasResourceBundle(target, 'translation')) {
      try {
        const translation = await loadLocaleTranslation(target)
        i18n.addResourceBundle(target, 'translation', translation, false, true)
      } catch (error) {
        if (target === 'en') throw error
        const fallback = await loadLocaleTranslation('en')
        i18n.addResourceBundle('en', 'translation', fallback, false, true)
        target = 'en'
      }
    }

    return baseChangeLanguage(target, callback)
  }
}

async function initializeI18n(): Promise<void> {
  let language: InterfaceLanguage = resolveInterfaceLanguage(detectedLanguage())
  let translation: TranslationMap

  try {
    translation = await loadLocaleTranslation(language)
  } catch (error) {
    if (language === 'en') {
      if (import.meta.env.DEV) {
        // eslint-disable-next-line no-console
        console.warn('[i18n] Failed to load translations', error)
      }
      translation = {}
    } else {
      language = 'en'
      try {
        translation = await loadLocaleTranslation('en')
      } catch (fallbackError) {
        if (import.meta.env.DEV) {
          // eslint-disable-next-line no-console
          console.warn('[i18n] Failed to load translations', fallbackError)
        }
        translation = {}
      }
    }
  }

  await i18n
    .use(LanguageDetector)
    .use(initReactI18next)
    .init({
      lng: language,
      resources: { [language]: { translation } },
      fallbackLng: 'en',
      supportedLngs: [...SUPPORTED_LANGUAGES],
      load: 'currentOnly',
      nsSeparator: false, // Allow literal colons in keys (e.g., URLs, labels)
      debug: import.meta.env.DEV,
      interpolation: {
        escapeValue: false, // not needed for react as it escapes by default
      },
      saveMissing: true,
      missingKeyHandler: () => {
        void ensureEnglishFallback()
      },
      detection: DETECTION_OPTIONS,
    })

  installDynamicLanguageLoader()
}

/**
 * Resolves once the active locale is loaded and i18n is ready to render.
 * The main entry awaits this promise before mounting React so the first paint
 * never flashes raw translation keys.
 */
export const i18nReady: Promise<void> = initializeI18n()

export default i18n
