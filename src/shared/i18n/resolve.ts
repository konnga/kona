import { LOCALE_OPTIONS, SUPPORTED_LOCALES, type LocaleId, type LocalePreference } from './types'

const LOCALE_SET = new Set<string>(SUPPORTED_LOCALES)

export function isLocaleId(value: unknown): value is LocaleId {
  return typeof value === 'string' && LOCALE_SET.has(value)
}

export function isLocalePreference(value: unknown): value is LocalePreference {
  return value === 'auto' || isLocaleId(value)
}

/**
 * Resolve an arbitrary BCP-47 / POSIX locale tag (e.g. "zh_CN", "ja-JP", "en-GB")
 * into one of Kona's supported locales. Unsupported locales fall back to "en".
 */
export function resolveSystemLocale(raw: string | undefined | null): LocaleId {
  if (!raw || typeof raw !== 'string') return 'en'
  const normalized = raw.trim().replace(/_/g, '-').toLowerCase()
  if (!normalized) return 'en'
  if (normalized.startsWith('zh')) return 'zh-CN'
  if (normalized.startsWith('ja')) return 'ja'
  if (normalized.startsWith('ko')) return 'ko'
  if (normalized.startsWith('en')) return 'en'
  return 'en'
}

export function localeNativeName(id: LocaleId): string {
  return LOCALE_OPTIONS.find(option => option.id === id)?.nativeName ?? id
}

export function intlLocaleFor(id: LocaleId): string {
  switch (id) {
    case 'zh-CN': return 'zh-CN'
    case 'ja': return 'ja-JP'
    case 'ko': return 'ko-KR'
    case 'en': return 'en-US'
  }
}
