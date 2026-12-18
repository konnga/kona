import data from './currency-regions.json'
import { intlLocale } from './i18n'
const regions: Record<string, string> = data.regions
export const CURRENCIES = [...new Set(['USD', ...Object.values(regions)])].sort()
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
  return { region, currency: regions[region] ?? 'USD' }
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
