import { t } from '@kona/shared/i18n'
import type { Store } from './store'
import type { UsagePriceRule } from '@kona/shared/usage-dashboard'
import { usagePriceRuleSchema } from './usage-query-schema'
import { usageHash } from './usage-parsers'
import { matchPrice, type PricingData } from './usage-pricing'
const KEY = 'usage.price-rules'
export class UsagePriceRules {
  private raw: string | undefined
  private cached: UsagePriceRule[] = []
  constructor(private store: Store) {}
  get rules() {
    const raw = this.store.setting(KEY)
    if (raw !== this.raw) {
      this.raw = raw
      try { const value: unknown = JSON.parse(raw ?? '[]'); this.cached = Array.isArray(value) && value.length <= 200 ? value.map(row => usagePriceRuleSchema.parse(row)) : [] } catch { this.cached = [] }
    }
    return this.cached
  }
  get revision() { return usageHash(this.rules) }
  changed(rule: UsagePriceRule, remove: boolean, prices: PricingData | null) {
    const value = usagePriceRuleSchema.parse(rule)
    value.model = value.model.trim().toLowerCase(); value.source = value.source.trim()
    if (!remove && value.target && !matchPrice(value.target, value.source, prices)) throw new Error(t('目标模型尚无价格，请选择价格表中的型号或填写自定义单价。'))
    const rows = this.rules.filter(row => row.source !== value.source || row.model.toLowerCase() !== value.model)
    if (!remove) rows.push(value)
    if (rows.length > 200) throw new Error(t('最多保存 200 条计价规则'))
    return rows
  }
  save(rule: UsagePriceRule, remove: boolean, revision: string, prices: PricingData | null) {
    if (revision !== this.revision) throw new Error(t('计价设置已变化，请重新预览后保存。'))
    this.store.setSetting(KEY, JSON.stringify(this.changed(rule, remove, prices)))
  }
}
