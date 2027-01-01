import type { Locale } from '../i18n/content'

const rawBase = import.meta.env.BASE_URL || '/'

export const BASE_URL = rawBase.endsWith('/') ? rawBase : `${rawBase}/`

export function withBase(path = ''): string {
  return `${BASE_URL}${path.replace(/^\/+/, '')}`
}

export type SitePage = 'home' | 'download' | 'changelog' | 'docs' | `docs/${string}`

export function pageUrl(lang: Locale, page: SitePage = 'home'): string {
  const locale = lang === 'en' ? 'en/' : ''
  return withBase(locale + (page === 'home' ? '' : page + '/'))
}
