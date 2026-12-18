export const SUPPORTED_LOCALES = ['zh-CN', 'en', 'zh-TW', 'ja', 'ko'] as const

export type LocaleId = (typeof SUPPORTED_LOCALES)[number]
export type LocalePreference = 'auto' | LocaleId

export interface LocaleOptionMeta {
  id: LocaleId
  nativeName: string
  englishName: string
}

export const LOCALE_OPTIONS: readonly LocaleOptionMeta[] = [
  { id: 'zh-CN', nativeName: '简体中文', englishName: 'Simplified Chinese' },
  { id: 'en', nativeName: 'English', englishName: 'English' },
  { id: 'zh-TW', nativeName: '繁體中文', englishName: 'Traditional Chinese' },
  { id: 'ja', nativeName: '日本語', englishName: 'Japanese' },
  { id: 'ko', nativeName: '한국어', englishName: 'Korean' },
] as const

export interface LocaleState {
  preference: LocalePreference
  locale: LocaleId
  systemLocale: string
  resolvedSystemLocale: LocaleId
}

export interface LocaleBridge {
  localeState?(): Promise<LocaleState>
  setLocale?(preference: LocalePreference): Promise<LocaleState>
  onLocaleChange?(listener: (state: LocaleState) => void): () => void
}
