import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  SUPPORTED_LOCALES,
  intlLocaleFor,
  liveI18n,
  resolveSystemLocale,
  setLocale,
  t,
  translateFor,
} from '../src/shared/i18n'
import { MESSAGE_CATALOGS } from '../src/shared/i18n/messages'
import { LocalePreferences, readStoredLocaleSync } from '../src/main/locale'

test('resolveSystemLocale maps system locales to supported locales with English fallback', () => {
  assert.equal(resolveSystemLocale('zh-CN'), 'zh-CN')
  assert.equal(resolveSystemLocale('zh_CN'), 'zh-CN')
  assert.equal(resolveSystemLocale('zh-Hans-SG'), 'zh-CN')
  assert.equal(resolveSystemLocale('zh-TW'), 'zh-TW')
  assert.equal(resolveSystemLocale('zh_HK'), 'zh-TW')
  assert.equal(resolveSystemLocale('zh-Hant-MO'), 'zh-TW')
  assert.equal(resolveSystemLocale('ja-JP'), 'ja')
  assert.equal(resolveSystemLocale('ja'), 'ja')
  assert.equal(resolveSystemLocale('ko-KR'), 'ko')
  assert.equal(resolveSystemLocale('en-US'), 'en')
  assert.equal(resolveSystemLocale('en-GB'), 'en')
  assert.equal(resolveSystemLocale('fr-FR'), 'en')
  assert.equal(resolveSystemLocale(''), 'en')
  assert.equal(resolveSystemLocale(undefined), 'en')
})

test('intlLocaleFor returns valid BCP 47 locale tags for every supported locale', () => {
  for (const id of SUPPORTED_LOCALES) {
    const tag = intlLocaleFor(id)
    assert.ok(new Intl.DateTimeFormat(tag).format(new Date(0)).length > 0)
  }
})

test('t() and liveI18n() dynamically react to locale changes and interpolate placeholders', () => {
  const prev = 'zh-CN' as const
  const labels = liveI18n(() => ({
    general: t('通用'),
    minutesAgo: (n: number) => t('{0} 分钟前', { 0: n }),
  }))

  try {
    setLocale('zh-CN')
    assert.equal(labels.general, '通用')
    assert.equal(labels.minutesAgo(5), '5 分钟前')

    setLocale('en')
    assert.notEqual(labels.general, '通用')
    assert.match(labels.minutesAgo(5), /5/)

    setLocale('ja')
    assert.notEqual(labels.general, '通用')
    assert.match(labels.minutesAgo(5), /5/)

    setLocale('ko')
    assert.notEqual(labels.general, '通用')
    assert.match(labels.minutesAgo(5), /5/)

    setLocale('zh-TW')
    assert.equal(translateFor('zh-CN', '通用'), '通用')
  } finally {
    setLocale(prev)
  }
})

test('LocalePreferences persists explicit selection and falls back to system locale on auto', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'kona-locale-test-'))
  const observed: string[] = []
  try {
    const prefs = new LocalePreferences(dir, 'ja-JP', state => observed.push(`${state.preference}:${state.locale}`))
    const initial = await prefs.get()
    assert.equal(initial.preference, 'auto')
    assert.equal(initial.locale, 'ja')
    assert.equal(initial.resolvedSystemLocale, 'ja')

    const updated = await prefs.set('en')
    assert.equal(updated.preference, 'en')
    assert.equal(updated.locale, 'en')
    assert.deepEqual(observed, ['en:en'])
    assert.equal(readStoredLocaleSync(dir, 'ja-JP'), 'en')

    const reloaded = new LocalePreferences(dir, 'ja-JP')
    const state = await reloaded.get()
    assert.equal(state.preference, 'en')
    assert.equal(state.locale, 'en')

    const backAuto = await reloaded.set('auto')
    assert.equal(backAuto.preference, 'auto')
    assert.equal(backAuto.locale, 'ja')
    assert.equal(readStoredLocaleSync(dir, 'ja-JP'), 'ja')

    await assert.rejects(() => reloaded.set('fr' as never))
  } finally {
    setLocale('zh-CN')
    await rm(dir, { recursive: true, force: true })
  }
})

test('all translation catalogs preserve placeholders and match key sets', () => {
  const locales = ['en', 'zh-TW', 'ja', 'ko'] as const
  const enKeys = Object.keys(MESSAGE_CATALOGS.en)
  assert.ok(enKeys.length > 1000, `Expected populated catalog, got ${enKeys.length} keys`)

  const placeholderRe = /\{[A-Za-z0-9_]+\}/g
  for (const loc of locales) {
    const catalog = MESSAGE_CATALOGS[loc]
    for (const key of enKeys) {
      const value = catalog[key]
      assert.equal(typeof value, 'string', `Missing translation in ${loc} for key: ${key}`)
      assert.ok(value.length > 0, `Empty translation in ${loc} for key: ${key}`)
      const expectedTokens = (key.match(placeholderRe) ?? []).sort()
      const actualTokens = (value.match(placeholderRe) ?? []).sort()
      assert.deepEqual(actualTokens, expectedTokens, `Placeholder mismatch in ${loc} for key: ${key} -> ${value}`)
    }
  }
})
