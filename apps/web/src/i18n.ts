import { computed, onMounted, onUnmounted, ref } from 'vue'
import {
  LOCALE_OPTIONS,
  ensureLocaleCatalog,
  intlLocale,
  isLocaleId,
  isLocalePreference,
  liveI18n,
  localeNativeName,
  onLocaleCatalogLoaded,
  registerLocaleAccessor,
  resolveSystemLocale,
  setLocale as setSharedLocale,
  t,
  type LocaleId,
  type LocalePreference,
  type LocaleState,
} from '@kona/shared/i18n'

const LOCALE_CACHE_KEY = 'kona.locale'
const PREFERENCE_CACHE_KEY = 'kona.localePreference'

function readCachedLocale(): LocaleId {
  if (typeof window === 'undefined') {
    try {
      const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
      const env = proc?.env?.KONA_LOCALE
      if (isLocaleId(env)) return env
    } catch {
      // Ignore in sandboxed environments.
    }
    return 'zh-CN'
  }
  try {
    const saved = localStorage.getItem(LOCALE_CACHE_KEY)
    if (isLocaleId(saved)) return saved
  } catch {
    // Ignore storage access errors in restricted contexts.
  }
  if (typeof navigator !== 'undefined' && navigator.language) {
    return resolveSystemLocale(navigator.language)
  }
  return 'zh-CN'
}

function readCachedPreference(): LocalePreference {
  try {
    const saved = localStorage.getItem(PREFERENCE_CACHE_KEY)
    if (isLocalePreference(saved)) return saved
  } catch {
    // Ignore storage access errors.
  }
  return 'auto'
}

function applyDocumentLocale(next: LocaleId) {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = next
  }
}

export const locale = ref<LocaleId>(readCachedLocale())
export const localePreference = ref<LocalePreference>(readCachedPreference())
export const localeState = ref<LocaleState | null>(null)
const catalogVersion = ref(0)

onLocaleCatalogLoaded(() => {
  catalogVersion.value++
})

registerLocaleAccessor(() => {
  void catalogVersion.value
  return locale.value
})
setSharedLocale(locale.value)
applyDocumentLocale(locale.value)

async function applyLocaleState(next: LocaleState): Promise<void> {
  await ensureLocaleCatalog(next.locale).catch(() => {})
  localeState.value = next
  localePreference.value = next.preference
  locale.value = next.locale
  setSharedLocale(next.locale)
  applyDocumentLocale(next.locale)
  try {
    localStorage.setItem(LOCALE_CACHE_KEY, next.locale)
    localStorage.setItem(PREFERENCE_CACHE_KEY, next.preference)
  } catch {
    // Ignore storage write errors.
  }
}

let initPromise: Promise<void> | null = null
let ipcSubscribed = false

export function initRendererLocale(): Promise<void> {
  if (!ipcSubscribed && typeof window !== 'undefined' && window.desktop?.onLocaleChange) {
    ipcSubscribed = true
    window.desktop.onLocaleChange(state => { void applyLocaleState(state) })
  }
  return initPromise ??= (async () => {
    await ensureLocaleCatalog(locale.value).catch(() => {})
    try {
      if (typeof window !== 'undefined' && window.desktop?.localeState) {
        const state = await window.desktop.localeState()
        await applyLocaleState(state)
      }
    } catch {
      // Keep cached / browser locale fallback.
    }
  })()
}

export async function setLocalePreference(preference: LocalePreference): Promise<void> {
  if (!isLocalePreference(preference)) return
  const systemLocale = localeState.value?.systemLocale || (typeof navigator !== 'undefined' ? navigator.language : '')
  const resolvedSystemLocale = localeState.value?.resolvedSystemLocale ?? resolveSystemLocale(systemLocale)
  const nextLocale: LocaleId = preference === 'auto' ? resolvedSystemLocale : preference

  if (typeof window !== 'undefined' && window.desktop?.setLocale) {
    const state = await window.desktop.setLocale(preference)
    await applyLocaleState(state)
    return
  }

  await applyLocaleState({
    preference,
    locale: nextLocale,
    systemLocale,
    resolvedSystemLocale,
  })
}

export function useI18n() {
  const saving = ref(false)
  const error = ref('')
  let unsubscribe: (() => void) | undefined

  onMounted(() => {
    void initRendererLocale()
    unsubscribe = window.desktop?.onLocaleChange?.(state => { void applyLocaleState(state) })
  })
  onUnmounted(() => unsubscribe?.())

  const preference = computed<LocalePreference>({
    get: () => localePreference.value,
    set: value => {
      saving.value = true
      error.value = ''
      void setLocalePreference(value)
        .catch(() => { error.value = t('语言设置保存失败，请重试') })
        .finally(() => { saving.value = false })
    },
  })

  const options = computed(() => {
    const resolved = localeState.value?.resolvedSystemLocale
      ?? resolveSystemLocale(typeof navigator !== 'undefined' ? navigator.language : '')
    return [
      { value: 'auto', label: t('跟随系统（{0}）', { 0: localeNativeName(resolved) }) },
      ...LOCALE_OPTIONS.map(option => ({ value: option.id, label: option.nativeName })),
    ]
  })

  return {
    locale,
    localePreference,
    localeState,
    preference,
    options,
    saving,
    error,
    setLocalePreference,
    t,
    intlLocale,
  }
}

export { LOCALE_OPTIONS, ensureLocaleCatalog, intlLocale, liveI18n, localeNativeName, t }
export type { LocaleId, LocalePreference, LocaleState }
