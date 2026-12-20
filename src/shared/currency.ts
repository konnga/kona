import { intlLocale } from './i18n'

// Common region-to-currency mappings aligned with supported exchange-rate quotes.
const REGIONS: Record<string, string> = {
  AT: 'EUR', AU: 'AUD', BE: 'EUR', BG: 'EUR', BR: 'BRL', CA: 'CAD', CH: 'CHF', CN: 'CNY',
  CY: 'EUR', CZ: 'CZK', DE: 'EUR', DK: 'DKK', EE: 'EUR', ES: 'EUR', FI: 'EUR', FR: 'EUR',
  GB: 'GBP', GR: 'EUR', HK: 'HKD', HR: 'EUR', HU: 'HUF', ID: 'IDR', IE: 'EUR', IL: 'ILS',
  IN: 'INR', IS: 'ISK', IT: 'EUR', JP: 'JPY', KR: 'KRW', LI: 'CHF', LT: 'EUR', LU: 'EUR',
  LV: 'EUR', MT: 'EUR', MX: 'MXN', MY: 'MYR', NL: 'EUR', NO: 'NOK', NZ: 'NZD', PH: 'PHP',
  PL: 'PLN', PT: 'EUR', RO: 'RON', SE: 'SEK', SG: 'SGD', SI: 'EUR', SK: 'EUR', TH: 'THB',
  TR: 'TRY', TW: 'TWD', US: 'USD', ZA: 'ZAR',
}

export const CURRENCIES = [...new Set(['USD', ...Object.values(REGIONS)])].sort()
export interface CurrencyState {
  preference: string; currency: string; defaultCurrency: string; region: string; locale: string
  rate: number | null; rateDate: string | null; status: 'ready' | 'cached' | 'unavailable'
}
export interface CurrencyBridge {
  currencyState(refresh?: boolean): Promise<CurrencyState>
  setCurrency(currency: string): Promise<CurrencyState>
  onCurrencyChange(listener: (value: CurrencyState) => void): () => void
}
export function regionalCurrency(locale: string, country = '') {
  let region = country.toUpperCase()
  if (!region) { try { const value = new Intl.Locale(locale.replace('_', '-')); region = value.region ?? value.maximize().region ?? '' } catch {} }
  return { region, currency: REGIONS[region] ?? 'USD' }
}
export function localCost(usd: number, state: CurrencyState | null, locale?: string): string | null {
  if (!state || state.rate === null || !Number.isFinite(usd) || usd < 0) return null
  const amount = usd * state.rate
  if (!Number.isFinite(amount)) return null
  return new Intl.NumberFormat(locale ?? state.locale, { style: 'currency', currency: state.currency, currencyDisplay: 'code' }).format(amount)
}
export function nativeMoney(amount: number, currency: string) {
  return new Intl.NumberFormat(intlLocale(), { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount)
}
