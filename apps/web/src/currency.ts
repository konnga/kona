import { computed, onMounted, onUnmounted, ref } from 'vue'
import { CURRENCIES, localCost, type CurrencyState } from '@kona/shared/currency'
import { intlLocale, t } from './i18n'

const state = ref<CurrencyState | null>(null)
let pending: Promise<void> | null = null

export function useCurrency() {
  let unsubscribe: (() => void) | undefined
  const error = ref(''), saving = ref(false)
  const load = () => pending ??= (async () => {
    try { if (window.desktop?.currencyState) state.value = await window.desktop.currencyState() } catch { /* USD totals remain available. */ }
  })().finally(() => { pending = null })
  onMounted(() => { unsubscribe = window.desktop?.onCurrencyChange?.(value => { state.value = value }); void load() })
  onUnmounted(() => unsubscribe?.())
  async function set(value: string) {
    if (!window.desktop?.setCurrency) { error.value = t('请重启 Kona 以加载货币设置'); return }
    saving.value = true; error.value = ''
    try { state.value = await window.desktop.setCurrency(value) } catch { error.value = t('货币设置保存失败，请重试') } finally { saving.value = false }
  }
  const preference = computed({ get: () => state.value?.preference ?? 'auto', set: value => { void set(value) } })
  const options = computed(() => {
    const names = new Intl.DisplayNames([intlLocale()], { type: 'currency' })
    const preferred = ['CNY', 'USD', 'EUR', 'JPY', 'GBP', 'HKD', 'TWD', 'SGD', 'AUD', 'CAD']
    const values = [...preferred, ...CURRENCIES.filter(value => !preferred.includes(value))]
    return [
      { value: 'auto', label: state.value ? t('跟随系统区域（{0}）', { 0: state.value.defaultCurrency }) : t('跟随系统区域') },
      ...values.map(value => ({ value, label: `${names.of(value) ?? value} · ${value}` })),
    ]
  })
  const rateLabel = computed(() => state.value?.currency === 'USD'
    ? t('美元')
    : state.value?.rateDate
      ? (state.value.status === 'cached'
        ? t('缓存汇率 · {0} · Frankfurter', { 0: state.value.rateDate })
        : t('汇率 · {0} · Frankfurter', { 0: state.value.rateDate }))
      : t('汇率暂不可用'))
  return { state, preference, options, saving, error, rateLabel, convert: (usd: number) => localCost(usd, state.value, intlLocale()), load }
}
