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
import i18next from 'i18next'
import { useEffect, useState } from 'react'

import { isHttpUrl } from '@/lib/content-format'
import { handleServerError } from '@/lib/handle-server-error'

import { getHomePageContent } from '../api'
import type { HomePageContentResult } from '../types'

const STORAGE_KEY = 'home_page_content'

/** Give the optional custom home page a short window before falling back. */
const HOME_CONTENT_TIMEOUT_MS = 3000

function readCachedContent(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? ''
  } catch {
    return ''
  }
}

function writeCachedContent(content: string) {
  try {
    if (content) {
      localStorage.setItem(STORAGE_KEY, content)
    } else {
      localStorage.removeItem(STORAGE_KEY)
    }
  } catch {
    // Storage can be unavailable (private mode); the content still renders.
  }
}

/**
 * Hook to load and manage custom home page content
 * Supports both Markdown/HTML content and iframe URLs
 *
 * The cached custom page (or the default home template when there is no cache)
 * is available on the first render. The request only refreshes it in the
 * background and is aborted after a short timeout, so a slow or stuck
 * `/api/home_page_content` can never hold the default hero hostage.
 */
export function useHomePageContent(): HomePageContentResult {
  const [content, setContent] = useState<string>(readCachedContent)
  // Kept for callers that still branch on it: the page is renderable at once.
  const isLoaded = true

  useEffect(() => {
    let mounted = true
    const controller = new AbortController()
    const timeoutId = window.setTimeout(() => {
      controller.abort()
    }, HOME_CONTENT_TIMEOUT_MS)

    const loadContent = async () => {
      try {
        const response = await getHomePageContent(controller.signal)
        const { success, data } = response

        if (!mounted) return

        if (success && data) {
          setContent(data)
          writeCachedContent(data)
        } else {
          // Clear content if API returns empty
          setContent('')
          writeCachedContent('')
        }
      } catch (error) {
        if (!mounted) return
        // The timeout is our own abort: the default/cached page is already on
        // screen, so there is nothing to report and nothing to replace it with.
        if (!controller.signal.aborted) {
          handleServerError(
            error,
            i18next.t('Failed to load home page content')
          )
        }
      } finally {
        window.clearTimeout(timeoutId)
      }
    }

    void loadContent()

    return () => {
      mounted = false
      window.clearTimeout(timeoutId)
      controller.abort()
    }
  }, [])

  const isUrl = isHttpUrl(content)

  return { content, isLoaded, isUrl }
}
