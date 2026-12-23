import { t } from '@kona/shared/i18n'
import { readFile, writeFile, rename, mkdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { CURRENCIES, regionalCurrency, type CurrencyState } from '@kona/shared/currency'

interface Rates { fetchedAt: number; values: Record<string, { rate: number; date: string }> }
const MAX_AGE = 30 * 86400000
export function parseCurrencyRates(input: unknown, now = Date.now()): Rates {
  if (!Array.isArray(input) || input.length > 500) throw new Error(t('汇率响应无效'))
  const values: Rates['values'] = Object.create(null)
  for (const value of input) {
    if (!value || typeof value !== 'object' || value.base !== 'USD' || !CURRENCIES.includes(value.quote)) continue
    const time = typeof value.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.date) ? Date.parse(value.date) : NaN
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value.date || time > now + 86400000 || now - time > MAX_AGE || typeof value.rate !== 'number' || !Number.isFinite(value.rate) || value.rate <= 0 || value.rate > 1e12) throw new Error(t('汇率数据无效'))
    values[value.quote] = { rate: value.rate, date: value.date }
  }
  if (!Object.keys(values).length) throw new Error(t('没有可用的汇率'))
  return { fetchedAt: now, values }
}
export class CurrencyPreferences {
  private preference = 'auto'
  private rates: Rates = { fetchedAt: 0, values: {} }
  private loaded: Promise<void> | null = null
  private pending: Promise<void> | null = null
  private writes: Promise<unknown> = Promise.resolve()
  private attemptedAt = 0
  private networkFailed = false
  private abort = new AbortController()
  constructor(private home: string, private locale: string, private country: string, private changed: (value: CurrencyState) => void = () => {}, private fetcher = fetch) {}
  private load() {
    return this.loaded ??= (async () => {
      try { const p = JSON.parse(await readFile(join(this.home, 'currency-preference.json'), 'utf8')); if (p.currency === 'auto' || CURRENCIES.includes(p.currency)) this.preference = p.currency } catch {}
      try {
        const file = join(this.home, 'currency-rates.json'); if ((await stat(file)).size > 1024 * 1024) return
        const saved = JSON.parse(await readFile(file, 'utf8'))
        const parsed = parseCurrencyRates(Object.entries(saved.values ?? {}).map(([quote, value]) => ({ base: 'USD', quote, ...value as object })))
        this.rates = { ...parsed, fetchedAt: typeof saved.fetchedAt === 'number' && saved.fetchedAt <= Date.now() ? saved.fetchedAt : 0 }
      } catch {}
    })()
  }
  private snapshot(): CurrencyState {
    const automatic = regionalCurrency(this.locale, this.country), currency = this.preference === 'auto' ? automatic.currency : this.preference
    const entry = this.rates.values[currency], valid = entry && Date.now() - Date.parse(entry.date) <= MAX_AGE
    return { preference: this.preference, currency, defaultCurrency: automatic.currency, region: automatic.region, locale: this.locale,
      rate: currency === 'USD' ? 1 : valid ? entry.rate : null, rateDate: currency === 'USD' ? null : valid ? entry.date : null,
      status: currency === 'USD' ? 'ready' : !valid ? 'unavailable' : this.networkFailed || Date.now() - this.rates.fetchedAt > 86400000 ? 'cached' : 'ready' }
  }
  async get(refresh = false) {
    await this.load()
    if (this.snapshot().currency !== 'USD' && (refresh || Date.now() - this.rates.fetchedAt >= 12 * 3600000) && (refresh || Date.now() - this.attemptedAt >= 300000)) await this.fetchRates()
    return this.snapshot()
  }
  set(currency: string): Promise<CurrencyState> {
    if (currency !== 'auto' && !CURRENCIES.includes(currency)) return Promise.reject(new Error(t('请选择有效币种')))
    const job = this.writes.then(async () => {
      await this.load(); await mkdir(this.home, { recursive: true })
      const file = join(this.home, 'currency-preference.json')
      await writeFile(`${file}.tmp`, JSON.stringify({ currency }), { mode: 0o600 }); await rename(`${file}.tmp`, file)
      this.preference = currency
      const state = await this.get(); this.changed(state); return state
    })
    this.writes = job.catch(() => {}); return job
  }
  private fetchRates() {
    if (this.pending) return this.pending
    if (this.abort.signal.aborted) return Promise.resolve()
    this.attemptedAt = Date.now()
    this.pending = (async () => {
      try {
        const r = await this.fetcher('https://api.frankfurter.dev/v2/rates?base=USD', { headers: { Accept: 'application/json' }, signal: AbortSignal.any([this.abort.signal, AbortSignal.timeout(5000)]), redirect: 'error' })
        if (!r.ok || Number(r.headers.get('content-length')) > 1024 * 1024) throw new Error(t('汇率暂不可用'))
        const reader = r.body?.getReader(); if (!reader) throw new Error(t('汇率为空'))
        const chunks: Uint8Array[] = []; let size = 0
        try { for (;;) { const result = await reader.read(); if (result.done) break; size += result.value.length; if (size > 1024 * 1024) throw new Error(t('汇率响应过大')); chunks.push(result.value) } } finally { await reader.cancel().catch(() => {}) }
        const rates = parseCurrencyRates(JSON.parse(Buffer.concat(chunks).toString('utf8')))
        await mkdir(this.home, { recursive: true }); const file = join(this.home, 'currency-rates.json')
        await writeFile(`${file}.tmp`, JSON.stringify(rates), { mode: 0o600 }); await rename(`${file}.tmp`, file)
        this.rates = rates; this.networkFailed = false
      } catch { this.networkFailed = true }
      this.changed(this.snapshot())
    })().finally(() => { this.pending = null })
    return this.pending
  }
  close() { this.abort.abort() }
}
