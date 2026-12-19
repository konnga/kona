import type { LocaleId } from '../types'

export type CatalogLocaleId = Exclude<LocaleId, 'zh-CN'>
export type MessageCatalog = Record<string, string>

const LOADERS: Record<CatalogLocaleId, () => Promise<{ messages: MessageCatalog }>> = {
  en: () => import('./en'),
  'zh-TW': () => import('./zh-TW'),
  ja: () => import('./ja'),
  ko: () => import('./ko'),
}

const loadedCatalogs: Partial<Record<CatalogLocaleId, MessageCatalog>> = {}
const loadingCatalogs: Partial<Record<CatalogLocaleId, Promise<MessageCatalog>>> = {}

export function getLoadedCatalog(locale: CatalogLocaleId): MessageCatalog | undefined {
  return loadedCatalogs[locale]
}

export function isCatalogLoaded(locale: CatalogLocaleId): boolean {
  return loadedCatalogs[locale] !== undefined
}

export function loadMessageCatalog(locale: CatalogLocaleId): Promise<MessageCatalog> {
  const cached = loadedCatalogs[locale]
  if (cached) return Promise.resolve(cached)
  return loadingCatalogs[locale] ??= LOADERS[locale]()
    .then(mod => {
      loadedCatalogs[locale] = mod.messages
      delete loadingCatalogs[locale]
      return mod.messages
    })
    .catch(err => {
      delete loadingCatalogs[locale]
      throw err
    })
}
