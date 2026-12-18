import { t, intlLocale } from './i18n'
import type { ChartDatum } from '@buddy-ui/vue'
import type { UsageGroup, UsageTokenBreakdown, UsageTotals } from '../../shared/usage-dashboard'

export const usageNumber = (value: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 }).format(value)
export const usageAxisNumber = (value: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value)
export const usageDollars = (value: number) => `$${value.toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: value > 0 && value < .01 ? 4 : 2 })}`
export const usageUnknown = (value: UsageTotals) => value.records > 0 && value.records === value.unknownRecords && value.tokens === 0
export const usageAmount = (value: UsageTotals) => usageUnknown(value) ? '—' : usageNumber(value.tokens)
export const usageMoney = (value: UsageTotals) => value.pricedTokens ? usageDollars(value.costUsd) : '—'
export const usageRequests = (value: UsageTotals) => value.unknownRequests && !value.requests ? t('请求次数未知') : t('{0}{1} 次请求', { 0: value.unknownRequests ? t('已知 ') : '', 1: value.requests.toLocaleString(intlLocale()) })
export function usageBreakdown(value: UsageTotals): UsageTokenBreakdown {
  if (value.breakdown) return value.breakdown
  // An already open window can briefly receive the previous backend shape.
  const cacheRead = value.cacheRead ?? 0, cacheWrite = value.cacheWrite ?? 0
  const remainder = Math.max(0, value.input - cacheRead - cacheWrite)
  const complete = value.cacheRead !== null && value.cacheWrite !== null
  return { input: complete ? remainder : 0, output: value.output, cacheRead, cacheWrite, unclassified: value.unsplitTokens + (complete ? 0 : remainder) }
}
export function usageCacheRate(value: UsageTotals) {
  if (!value.cacheSampleInput) return t('缓存命中率未知')
  const label = value.cacheRead === null || value.unknownRecords > 0 ? t('已知样本命中率') : t('缓存命中率')
  return `${label} ${(value.cacheSampleRead / value.cacheSampleInput * 100).toFixed(1)}%`
}
export const usageChartColors = {
  tokens: 'var(--au-chart-6)',
  input: 'var(--au-chart-6)',
  output: 'var(--au-chart-7)',
  cacheRead: 'color-mix(in srgb, var(--au-chart-8) 65%, var(--au-chart-3))',
  cacheWrite: 'var(--au-chart-3)',
  cost: 'color-mix(in srgb, var(--au-chart-8) 70%, var(--au-chart-3))',
  trend: 'var(--au-chart-6)',
  activity: 'var(--au-chart-7)',
  other: 'var(--au-text-tertiary)',
}
export const usageColors = ['var(--au-chart-6)', usageChartColors.input, usageChartColors.output, usageChartColors.cost, usageChartColors.cacheWrite, usageChartColors.trend, usageChartColors.activity, usageChartColors.tokens, 'var(--au-chart-2)']
export const usageActivityColor = (level: number) => level === 0 ? 'var(--au-surface-muted)' : `color-mix(in srgb, ${usageChartColors.activity} ${25 + level * 18}%, var(--au-surface-muted))`

/** Decorative trend only; nulls create gaps instead of implying zero consumption. */
export function usageSparkline(values: (number | null)[]) {
  const known = values.filter((value): value is number => value !== null)
  if (known.length < 2) return ''
  const min = Math.min(...known), span = Math.max(...known) - min || 1
  let gap = true
  return values.map((value, index) => {
    if (value === null) { gap = true; return '' }
    const command = gap ? 'M' : 'L'; gap = false
    return `${command}${(index / Math.max(1, values.length - 1) * 76 + 2).toFixed(1)},${(27 - (value - min) / span * 22).toFixed(1)}`
  }).join(' ')
}

export function usageHeatmap(days: UsageGroup[]): ChartDatum[] {
  if (!days.length) return []
  const first = Date.parse(`${days[0]!.id}T12:00:00Z`), start = first - (new Date(first).getUTCDay() + 6) % 7 * 86400000
  const last = Date.parse(`${days.at(-1)!.id}T12:00:00Z`), byDay = new Map(days.map(day => [day.id, day]))
  const weeks: ChartDatum[] = []
  for (let at = start; at <= last; at += 7 * 86400000) {
    const id = new Date(at).toISOString().slice(0, 10), values: Record<string, number | null> = {}
    for (let day = 0; day < 7; day++) {
      const row = byDay.get(new Date(at + day * 86400000).toISOString().slice(0, 10))
      values[String(day)] = row && !usageUnknown(row) ? row.tokens : null
    }
    weeks.push({ id, label: id.slice(5).replace('-', '/'), values })
  }
  return weeks
}
