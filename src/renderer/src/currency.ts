import { computed, onMounted, onUnmounted, ref } from 'vue'
import { CURRENCIES, localCost, type CurrencyState } from '../../shared/currency'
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
    if (!window.desktop?.setCurrency) { error.value = '请重启 Kona 以加载货币设置'; return }
    saving.value = true; error.value = ''
    try { state.value = await window.desktop.setCurrency(value) } catch { error.value = '货币设置保存失败，请重试' } finally { saving.value = false }
  }
  const preference = computed({ get: () => state.value?.preference ?? 'auto', set: value => { void set(value) } })
  const options = computed(() => {
    const names = new Intl.DisplayNames([state.value?.locale ?? navigator.language], { type: 'currency' })
    const preferred = ['CNY', 'USD', 'EUR', 'JPY', 'GBP', 'HKD', 'TWD', 'SGD', 'AUD', 'CAD']
    const values = [...preferred, ...CURRENCIES.filter(value => !preferred.includes(value))]
    return [{ value: 'auto', label: `跟随系统区域${state.value ? `（${state.value.defaultCurrency}）` : ''}` }, ...values.map(value => ({ value, label: `${names.of(value) ?? value} · ${value}` }))]
  })
  const rateLabel = computed(() => state.value?.currency === 'USD' ? '美元' : state.value?.rateDate ? `${state.value.status === 'cached' ? '缓存' : ''}汇率 · ${state.value.rateDate} · Frankfurter` : '汇率暂不可用')
  return { state, preference, options, saving, error, rateLabel, convert: (usd: number) => localCost(usd, state.value), load }
}
