import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ensureLocaleCatalog,
  isLocalePreference,
  resolveSystemLocale,
  setLocale,
  t,
  type LocaleId,
  type LocalePreference,
  type LocaleState,
} from '@kona/shared/i18n'

export const LOCALE_PREFERENCE_FILE = 'locale-preference.json'

export function readStoredLocaleSync(home: string, systemLocale: string): LocaleId {
  try {
    const raw = JSON.parse(readFileSync(join(home, LOCALE_PREFERENCE_FILE), 'utf8')) as { locale?: unknown }
    if (isLocalePreference(raw?.locale)) {
      return raw.locale === 'auto' ? resolveSystemLocale(systemLocale) : raw.locale
    }
  } catch {
    // Missing or unreadable file falls back to system locale.
  }
  return resolveSystemLocale(systemLocale)
}

export class LocalePreferences {
  private preference: LocalePreference = 'auto'
  private loaded: Promise<void> | null = null
  private writes: Promise<unknown> = Promise.resolve()

  constructor(
    private home: string,
    private systemLocale: string,
    private changed: (state: LocaleState) => void = () => {},
  ) {}

  private load(): Promise<void> {
    return this.loaded ??= (async () => {
      try {
        const raw = JSON.parse(await readFile(join(this.home, LOCALE_PREFERENCE_FILE), 'utf8')) as { locale?: unknown }
        if (isLocalePreference(raw?.locale)) this.preference = raw.locale
      } catch {
        // Default to 'auto' when absent or unreadable.
      }
      const initialLocale = this.snapshot().locale
      await ensureLocaleCatalog(initialLocale).catch(() => {})
      setLocale(initialLocale)
    })()
  }

  snapshot(): LocaleState {
    const resolvedSystemLocale = resolveSystemLocale(this.systemLocale)
    const locale: LocaleId = this.preference === 'auto' ? resolvedSystemLocale : this.preference
    return {
      preference: this.preference,
      locale,
      systemLocale: this.systemLocale,
      resolvedSystemLocale,
    }
  }

  async get(): Promise<LocaleState> {
    await this.load()
    return this.snapshot()
  }

  set(preference: string): Promise<LocaleState> {
    if (!isLocalePreference(preference)) return Promise.reject(new Error(t('请选择有效语言')))
    const job = this.writes.then(async () => {
      await this.load()
      await mkdir(this.home, { recursive: true })
      const file = join(this.home, LOCALE_PREFERENCE_FILE)
      await writeFile(`${file}.tmp`, JSON.stringify({ locale: preference }), { mode: 0o600 })
      await rename(`${file}.tmp`, file)
      this.preference = preference
      const state = this.snapshot()
      await ensureLocaleCatalog(state.locale).catch(() => {})
      setLocale(state.locale)
      this.changed(state)
      return state
    })
    this.writes = job.catch(() => {})
    return job
  }
}
