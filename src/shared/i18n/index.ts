import { getLoadedCatalog, isCatalogLoaded, loadMessageCatalog, type CatalogLocaleId } from './messages'
import { intlLocaleFor, isLocaleId, isLocalePreference, localeNativeName, resolveSystemLocale } from './resolve'
import { LOCALE_OPTIONS, SUPPORTED_LOCALES, type LocaleBridge, type LocaleId, type LocaleOptionMeta, type LocalePreference, type LocaleState } from './types'

export {
  LOCALE_OPTIONS,
  SUPPORTED_LOCALES,
  intlLocaleFor,
  isCatalogLoaded,
  isLocaleId,
  isLocalePreference,
  localeNativeName,
  resolveSystemLocale,
}
export type { CatalogLocaleId, LocaleBridge, LocaleId, LocaleOptionMeta, LocalePreference, LocaleState }

export type MessageParams = Record<string, string | number | boolean | bigint | Uint8Array | null | undefined>

function readInitialLocale(): LocaleId {
  try {
    const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    const env = proc?.env?.KONA_LOCALE
    if (isLocaleId(env)) return env
  } catch {
    // Browser / sandboxed renderer without process.env
  }
  return 'zh-CN'
}

let activeLocale: LocaleId = readInitialLocale()
let localeAccessor: (() => LocaleId) | null = null
let catalogVersion = 0
const listeners = new Set<(locale: LocaleId) => void>()
const catalogListeners = new Set<(locale: CatalogLocaleId) => void>()

function notifyCatalogLoaded(locale: CatalogLocaleId): void {
  catalogVersion++
  for (const listener of catalogListeners) {
    try { listener(locale) } catch { /* ignore subscriber errors */ }
  }
}

/**
 * Lazily load the message catalog for a non-zh-CN locale.
 * zh-CN is the source language and never loads any catalog bundle.
 */
export async function ensureLocaleCatalog(locale: LocaleId): Promise<void> {
  if (locale === 'zh-CN') return
  if (isCatalogLoaded(locale)) return
  await loadMessageCatalog(locale)
  notifyCatalogLoaded(locale)
}

export function onLocaleCatalogLoaded(listener: (locale: CatalogLocaleId) => void): () => void {
  catalogListeners.add(listener)
  return () => catalogListeners.delete(listener)
}

/**
 * Allows the Vue renderer to plug in a reactive ref getter so every t() and
 * intlLocale() call automatically registers as a reactive Vue dependency.
 */
export function registerLocaleAccessor(accessor: () => LocaleId): void {
  localeAccessor = accessor
}

export function getLocale(): LocaleId {
  return localeAccessor ? localeAccessor() : activeLocale
}

export function setLocale(locale: LocaleId): void {
  if (!isLocaleId(locale)) return
  if (locale !== 'zh-CN' && !isCatalogLoaded(locale)) {
    void ensureLocaleCatalog(locale).catch(() => {})
  }
  if (activeLocale === locale) return
  activeLocale = locale
  for (const listener of listeners) {
    try { listener(locale) } catch { /* ignore subscriber errors */ }
  }
}

export function onLocaleChanged(listener: (locale: LocaleId) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function intlLocale(locale?: LocaleId): string {
  return intlLocaleFor(locale ?? getLocale())
}

function interpolate(template: string, params?: MessageParams): string {
  if (!params) return template
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (match, name: string) => {
    if (!(name in params)) return match
    const value = params[name]
    return value === null || value === undefined ? '' : String(value)
  })
}

export function translateFor(locale: LocaleId, key: string, params?: MessageParams): string {
  let template = key
  if (locale !== 'zh-CN') {
    const catalog = getLoadedCatalog(locale)
    const hit = catalog?.[key]
    if (hit !== undefined && hit !== '') {
      template = hit
    } else if (locale !== 'en') {
      const enFallback = getLoadedCatalog('en')?.[key]
      if (enFallback !== undefined && enFallback !== '') template = enFallback
    }
  }
  return interpolate(template, params)
}

/**
 * Translate a Simplified Chinese source string into the active locale.
 * In the Vue renderer this reads the reactive locale ref automatically.
 */
export function t(key: string, params?: MessageParams): string {
  return translateFor(getLocale(), key, params)
}

/**
 * Wrap a static object/array definition with a lazy Proxy that re-evaluates
 * its factory on property access, making static label maps / option lists
 * automatically reactive to locale changes and async catalog loads.
 */
export function liveI18n<T extends object>(factory: () => T): T {
  const sample = factory()
  const target = (Array.isArray(sample) ? [] : {}) as T
  let cachedLocale: LocaleId | null = null
  let cachedVersion = -1
  let cachedValue: T = sample
  const resolve = (): T => {
    const loc = getLocale()
    if (cachedLocale !== loc || cachedVersion !== catalogVersion) {
      cachedLocale = loc
      cachedVersion = catalogVersion
      cachedValue = factory()
    }
    return cachedValue
  }
  return new Proxy(target, {
    get(_t, prop) {
      const current = resolve()
      const value = Reflect.get(current, prop, current)
      return typeof value === 'function' ? value.bind(current) : value
    },
    has(_t, prop) {
      return Reflect.has(resolve(), prop)
    },
    ownKeys() {
      return Reflect.ownKeys(resolve())
    },
    getOwnPropertyDescriptor(_t, prop) {
      const desc = Reflect.getOwnPropertyDescriptor(resolve(), prop)
      if (!desc) return undefined
      return { ...desc, configurable: true }
    },
    getPrototypeOf() {
      return Reflect.getPrototypeOf(resolve())
    },
  })
}
