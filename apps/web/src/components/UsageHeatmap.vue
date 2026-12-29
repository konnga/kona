<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { BPopover, BScrollArea, BSpinner } from '@buddy-ui/vue'
import type { UsageDay } from '@kona/shared/usage-dashboard'
import { usageActivityColor, usageAmount, usageCacheRate, usageColors, usageChartColors, usageDollars, usageMoney, usageNumber, usageRequests, usageUnknown } from '../usage-presentation'
import UsageModelIcon from './UsageModelIcon.vue'

const props = defineProps<{ days: UsageDay[]; loading: boolean; error: string; selectedDate?: string | undefined }>()
const emit = defineEmits<{ selectDate: [date: string] }>()
const root = ref<HTMLElement>(), scroll = ref<InstanceType<typeof BScrollArea>>()
const openDay = ref(''), focused = ref('')
const compact = ref(window.innerWidth < 768)
const weekdays = liveI18n(() => ([t('一'), t('二'), t('三'), t('四'), t('五'), t('六'), t('日')]))
const heading = (id: string) => t('{0} · 周{1}', { 0: id, 1: weekdays[(new Date(`${id}T12:00:00Z`).getUTCDay() + 6) % 7] })
const maximum = computed(() => Math.max(1, ...props.days.map(day => day.tokens)))
const byDay = computed(() => new Map(props.days.map(day => [day.id, day])))
const weeks = computed(() => {
  if (!props.days.length) return []
  const first = Date.parse(`${props.days[0]!.id}T12:00:00Z`), last = Date.parse(`${props.days.at(-1)!.id}T12:00:00Z`)
  const start = first - (new Date(first).getUTCDay() + 6) % 7 * 86400000
  return Array.from({ length: Math.floor((last - start) / 604800000) + 1 }, (_, index) => ({
    id: new Date(start + index * 604800000).toISOString().slice(0, 10),
    days: weekdays.map((_, day) => byDay.value.get(new Date(start + index * 604800000 + day * 86400000).toISOString().slice(0, 10))),
  }))
})
const grid = computed(() => weekdays.map((label, day) => ({ label, cells: weeks.value.map((week, column) => ({ index: day * weeks.value.length + column, day: week.days[day] })) })))
const monthLabels = computed(() => {
  let lastLabel = -10
  return weeks.value.map((week, index) => {
    if (index !== 0 && (week.id.slice(0, 7) === weeks.value[index - 1]?.id.slice(0, 7) || index - lastLabel < 3)) return ''
    lastLabel = index
    return t('{0}月', { 0: Number(week.id.slice(5, 7)) })
  })
})
const summary = computed(() => {
  const ordered = [...props.days].sort((a, b) => a.id.localeCompare(b.id))
  let totalTokens = 0, activeCount = 0, maxStreak = 0, streak = 0, previousActive = '', maxStart = '', maxEnd = '', streakStart = '', peakTokens = 0, peakDate = ''
  for (const day of ordered) {
    totalTokens += day.tokens
    if (day.tokens > 0) {
      activeCount++
      streak = previousActive && Date.parse(`${day.id}T12:00:00Z`) - Date.parse(`${previousActive}T12:00:00Z`) === 86400000 ? streak + 1 : 1
      previousActive = day.id
      if (day.tokens > peakTokens) { peakTokens = day.tokens; peakDate = day.id }
      if (streak === 1) streakStart = day.id
      if (streak > maxStreak) { maxStreak = streak; maxStart = streakStart; maxEnd = day.id }
    } else {
      streak = 0
      previousActive = ''
    }
  }
  let cursor = ordered.length - 1
  if (
    cursor > 0
    && ordered[cursor]!.tokens <= 0
    && Date.parse(`${ordered[cursor]!.id}T12:00:00Z`) - Date.parse(`${ordered[cursor - 1]!.id}T12:00:00Z`) === 86400000
  ) {
    cursor--
  }
  let currentStreak = 0, currentEnd = ''
  for (let i = cursor; i >= 0; i--) {
    const day = ordered[i]!
    if (day.tokens <= 0) break
    if (currentEnd && Date.parse(`${currentEnd}T12:00:00Z`) - Date.parse(`${day.id}T12:00:00Z`) !== 86400000) break
    currentStreak++
    currentEnd = day.id
  }
  return {
    activeCount,
    dailyAverage: activeCount ? Math.round(totalTokens / activeCount) : 0,
    currentStreak,
    maxStreak,
    maxStart,
    maxEnd,
    peakTokens,
    peakDate,
  }
})
const shortDate = (iso: string) => iso ? `${Number(iso.slice(5, 7))}/${iso.slice(8, 10)}` : ''
const active = computed(() => byDay.value.get(openDay.value))
const modelRows = computed(() => {
  const models = active.value?.models ?? []
  const direct = models.length > 6 ? models.slice(0, 5) : models
  const rows = direct.map((model, index) => ({ id: model.id, label: model.label, tokens: model.tokens, unknown: usageUnknown(model), color: usageColors[index % usageColors.length]!, other: false }))
  if (models.length > 6) {
    const tail = models.slice(5)
    rows.push({ id: 'other', label: t('其他（{0}）', { 0: tail.length }), tokens: tail.reduce((n, row) => n + row.tokens, 0), unknown: tail.every(usageUnknown), color: usageChartColors.other, other: true })
  }
  return rows
})
function color(day: UsageDay | undefined) {
  if (!day) return 'transparent'
  if (usageUnknown(day) || !day.tokens) return usageActivityColor(0)
  return usageActivityColor(Math.ceil(Math.min(1, day.tokens / maximum.value) * 4))
}
function setOpen(day: string, open: boolean) {
  if (open) openDay.value = day
  else if (openDay.value === day) openDay.value = ''
}
function select(day: string) { emit('selectDate', day); openDay.value = '' }
function focus(event: FocusEvent, day: string) {
  focused.value = day
  if (!compact.value && (event.currentTarget as HTMLElement).matches(':focus-visible')) openDay.value = day
}
function navigate(event: KeyboardEvent, day: UsageDay) {
  const offset = event.key === 'ArrowRight' ? 7 : event.key === 'ArrowLeft' ? -7 : event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
  if (event.key === 'Escape') { openDay.value = ''; return }
  if (!offset && event.key !== 'Home' && event.key !== 'End') return
  event.preventDefault()
  const date = new Date(Date.parse(`${day.id}T12:00:00Z`) + offset * 86400000).toISOString().slice(0, 10)
  const target = event.key === 'Home' ? props.days[0]?.id : event.key === 'End' ? props.days.at(-1)?.id : date
  if (target && byDay.value.has(target)) {
    focused.value = target
    root.value?.querySelector<HTMLButtonElement>(`[data-usage-date="${target}"]`)?.focus()
    openDay.value = target
  }
}
function revealRecentDays() { if (window.innerWidth < 768 && scroll.value?.viewport) scroll.value.viewport.scrollLeft = scroll.value.viewport.scrollWidth }
function close() { openDay.value = '' }
function resized() { compact.value = window.innerWidth < 768; close(); revealRecentDays() }
function onScroll(event: Event) {
  if (!openDay.value) return
  const element = event.target
  if (element === document || element instanceof Element && (element.contains(root.value ?? null) || root.value?.contains(element))) close()
}
let observer: ResizeObserver | undefined
watch(() => props.days, async () => { close(); focused.value = props.days.at(-1)?.id ?? ''; await nextTick(); revealRecentDays() })
onMounted(() => {
  focused.value = props.days.at(-1)?.id ?? ''
  observer = new ResizeObserver(() => { close(); revealRecentDays() }); if (root.value) observer.observe(root.value)
  window.addEventListener('scroll', onScroll, { capture: true, passive: true }); window.addEventListener('resize', resized)
  revealRecentDays()
})
onUnmounted(() => { observer?.disconnect(); window.removeEventListener('scroll', onScroll, { capture: true }); window.removeEventListener('resize', resized) })
</script>

<template>
  <section ref="root" class="usage-card usage-heatmap" :aria-label="t('活跃记录')">
    <div class="usage-card-heading">
  <h2>{{ t('活跃记录') }}<span class="usage-period">{{ t('近一年') }}</span></h2>
  <div class="usage-calendar-intensity" aria-hidden="true"><span>{{ t('少') }}</span><i v-for="level in 5" :key="level" :style="{ background: usageActivityColor(level - 1) }" /><span>{{ t('多') }}</span></div>
</div>
    <p v-if="error" role="status" class="usage-empty">{{ error }}</p>
    <BSpinner v-else-if="!days.length && loading" :label="t('正在读取活跃记录')" />
    <BScrollArea v-else ref="scroll" :label="t('每日活跃用量')" orientation="horizontal" class="usage-calendar-scroll">
      <div class="usage-calendar" role="group" :aria-label="t('每日活跃用量矩阵')" :style="{ '--usage-weeks': weeks.length }">
        <span />
        <span v-for="(label, index) in monthLabels" :key="weeks[index]!.id" class="usage-calendar-month" aria-hidden="true">{{ label }}</span>
        <template v-for="row in grid" :key="row.label">
          <span class="usage-calendar-weekday" aria-hidden="true">{{ row.label }}</span>
          <template v-for="cell in row.cells" :key="cell.index">
            <BPopover v-if="cell.day" :open="openDay === cell.day.id" :label="t('{0} 用量详情', { 0: cell.day.id })" :trigger-mode="compact ? 'click' : 'hover'" side="top" :width="360" :show-close="false" class="usage-day-popover" @update:open="setOpen(cell.day.id, $event)" @open-auto-focus.prevent @close-auto-focus.prevent>
              <template #trigger><button type="button" class="usage-calendar-cell" :data-cell="cell.index" :data-usage-date="cell.day.id" :data-selected="selectedDate === cell.day.id || undefined" :data-tokens="cell.day.tokens" :tabindex="focused === cell.day.id ? 0 : -1" :aria-label="`${heading(cell.day.id)}，${usageAmount(cell.day)} Token`" :style="{ background: color(cell.day) }" @click="!compact && select(cell.day.id)" @focus="focus($event, cell.day.id)" @keydown="navigate($event, cell.day)" /></template>
              <template v-if="active">
                <h3 class="usage-day-heading">{{ heading(active.id) }}</h3>
                <div class="usage-day-total"><strong>{{ usageAmount(active) }}</strong><span>{{ active.estimatedTokens ? t('Token（含估算）') : active.unknownRecords ? t('已知 Token') : t('总 Token') }}</span><span class="usage-day-cost" :aria-description="t('预估费用 · {0}% Token 可计价', { 0: active.tokens ? Math.round(active.pricedTokens / active.tokens * 100) : 0 })">{{ !active.records ? usageDollars(0) : usageMoney(active) }}</span></div>
                <div class="usage-day-metrics"><span>{{ usageRequests(active) }}</span><span>{{ usageCacheRate(active) }}</span></div>
                <div v-if="active.tokens" class="usage-day-composition" aria-hidden="true"><i v-for="model in modelRows" :key="model.id" :style="{ width: `${model.tokens / active.tokens * 100}%`, background: model.color }" /></div>
                <table v-if="modelRows.length" class="usage-day-table" :aria-label="t('当日模型 Token 构成')">
                  <thead><tr><th scope="col">{{ t('模型') }}</th><th scope="col">Token</th><th scope="col">{{ t('占比') }}</th></tr></thead>
                  <tbody><tr v-for="model in modelRows" :key="model.id"><th scope="row"><span><UsageModelIcon v-if="!model.other" :model="model.id" /><i v-else :style="{ background: model.color }" /><span>{{ model.label }}</span></span></th><td>{{ model.unknown ? '—' : usageNumber(model.tokens) }}</td><td>{{ active.tokens && !model.unknown ? `${(model.tokens / active.tokens * 100).toFixed(1)}%` : '—' }}</td></tr></tbody>
                </table>
                <p v-else class="usage-day-note">{{ t('当日暂无用量记录') }}</p>
                <p v-if="active.unpricedTokens" class="usage-day-note">{{ usageNumber(active.unpricedTokens) }} {{ t('Token 尚未计价') }}</p>
                <p v-if="active.unknownRecords" class="usage-day-note">{{ active.unknownRecords }} {{ t('条记录用量缺失') }}</p>
              </template>
            </BPopover>
            <span v-else class="usage-calendar-padding" aria-hidden="true" />
          </template>
        </template>
      </div>
    </BScrollArea>
    <div v-if="days.length" class="usage-calendar-summary">
      <div class="usage-calendar-stat">
        <span class="usage-calendar-stat-label">{{ t('活跃天数') }}</span>
        <div class="usage-calendar-stat-value"><strong>{{ summary.activeCount }}</strong><span>/ {{ t('{0} 天', { 0: days.length }) }}</span></div>
      </div>
      <div class="usage-calendar-stat">
        <span class="usage-calendar-stat-label">{{ t('当前连续天数') }}</span>
        <div class="usage-calendar-stat-value"><strong>{{ t('{0} 天', { 0: summary.currentStreak }) }}</strong></div>
      </div>
      <div class="usage-calendar-stat">
        <span class="usage-calendar-stat-label">{{ t('最长连续天数') }}</span>
        <div class="usage-calendar-stat-value"><strong>{{ t('{0} 天', { 0: summary.maxStreak }) }}</strong><span v-if="summary.maxStreak">{{ shortDate(summary.maxStart) }} – {{ shortDate(summary.maxEnd) }}</span></div>
      </div>
      <div class="usage-calendar-stat">
        <span class="usage-calendar-stat-label">{{ t('日均') }}</span>
        <div class="usage-calendar-stat-value"><strong>{{ summary.activeCount ? usageNumber(summary.dailyAverage) : '—' }}</strong></div>
      </div>
      <div class="usage-calendar-stat">
        <span class="usage-calendar-stat-label">{{ t('最活跃的一天') }}</span>
        <div class="usage-calendar-stat-value"><strong>{{ summary.peakTokens ? usageNumber(summary.peakTokens) : '—' }}</strong><span v-if="summary.peakDate">{{ shortDate(summary.peakDate) }}</span></div>
      </div>
    </div>
  </section>
</template>

<style>
.usage-calendar-scroll { padding: 3px; }
.usage-calendar { display: grid; grid-template-columns: 24px repeat(var(--usage-weeks), minmax(10px, 1fr)); gap: 3px; min-width: calc(24px + var(--usage-weeks) * 13px); padding: 2px 0; }
.usage-calendar-cell, .usage-calendar-padding { display: block; height: 12px; min-width: 0; border: 0; border-radius: 3px; padding: 0; }
.usage-calendar-cell { cursor: pointer; }
.usage-calendar-cell:hover, .usage-calendar-cell[data-state='open'], .usage-calendar-cell[data-selected] { box-shadow: inset 0 0 0 1.5px var(--au-text); }
.usage-calendar-cell:focus-visible { outline: 2px solid var(--au-accent); outline-offset: 1px; }
.usage-calendar-month { overflow: visible; height: 18px; white-space: nowrap; }
.usage-calendar-month, .usage-calendar-weekday { font-size: 12px; line-height: 12px; color: var(--au-text-secondary); }
.usage-calendar-intensity { display: flex; justify-content: flex-end; align-items: center; gap: 4px; color: var(--au-text-secondary); font-size: 12px; }
.usage-calendar-intensity i { display: block; width: 10px; height: 10px; border-radius: 3px; }
.usage-calendar-summary { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); margin-top: 18px; font-variant-numeric: tabular-nums; }
.usage-calendar-stat { display: flex; flex-direction: column; gap: 5px; min-width: 0; padding-inline: 12px; }
.usage-calendar-stat:first-child { padding-inline-start: 0; }
.usage-calendar-stat:last-child { padding-inline-end: 0; }
.usage-calendar-stat + .usage-calendar-stat { border-inline-start: 1px solid var(--au-line); }
.usage-calendar-stat-label { font-size: 12px; line-height: 1.3; color: var(--au-text-secondary); white-space: nowrap; }
.usage-calendar-stat-value { display: flex; align-items: baseline; flex-wrap: wrap; gap: 2px 6px; line-height: 1.25; }
.usage-calendar-stat-value strong { font-size: 15px; font-weight: 650; letter-spacing: -.01em; color: var(--au-text); white-space: nowrap; }
.usage-calendar-stat-value span { font-size: 12px; color: var(--au-text-secondary); white-space: nowrap; }
@container (max-width: 760px) {
  .usage-calendar-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 14px; }
  .usage-calendar-stat { padding-inline: 0; }
  .usage-calendar-stat + .usage-calendar-stat { border-inline-start: 0; }
  .usage-calendar-stat:nth-child(even) { border-inline-start: 1px solid var(--au-line); padding-inline-start: 16px; }
}
@media (max-width: 767px) {
  .usage-calendar-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 14px; }
  .usage-calendar-stat { padding-inline: 0; }
  .usage-calendar-stat + .usage-calendar-stat { border-inline-start: 0; }
  .usage-calendar-stat:nth-child(even) { border-inline-start: 1px solid var(--au-line); padding-inline-start: 16px; }
}
.usage-day-popover.au-popover { --au-popover-padding: 16px; border-radius: 14px; border: 1px solid var(--au-line); box-shadow: var(--au-shadow); font-variant-numeric: tabular-nums; }
.usage-day-heading { margin: 0 0 13px; font-size: 13px; font-weight: 600; color: var(--au-text); }
.usage-day-total { display: flex; align-items: baseline; gap: 7px; color: var(--au-text-secondary); font-size: 12px; }
.usage-day-total strong { font-size: 27px; line-height: 1.2; letter-spacing: -.04em; font-weight: 650; color: var(--au-text); }
.usage-day-cost { margin-left: auto; font-size: 14px; font-weight: 600; color: var(--au-text); }
.usage-day-metrics { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 5px 10px; font-size: 12px; color: var(--au-text-secondary); margin-top: 10px; }
.usage-day-composition { display: flex; height: 8px; border-radius: 5px; overflow: hidden; background: var(--au-surface-muted); margin: 18px 0 13px; }
.usage-day-composition i { display: block; height: 100%; border-right: 1px solid var(--au-surface); }
.usage-day-table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 12px; }
.usage-day-table :is(th, td) { padding: 6px 0; font-weight: 400; text-align: right; }
.usage-day-table th:first-child { text-align: left; }
.usage-day-table :is(th, td):nth-child(2) { width: 68px; }
.usage-day-table :is(th, td):nth-child(3) { width: 53px; }
.usage-day-table thead { color: var(--au-text-secondary); font-size: 12px; }
.usage-day-table tbody th > span { display: flex; align-items: center; min-width: 0; gap: 7px; --au-icon-size: 17px; padding-right: 8px; }
.usage-day-table tbody th > span > span:last-child { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.usage-day-table tbody th i { width: 8px; height: 8px; border-radius: 50%; flex: none; }
.usage-day-note { margin: 9px 0 0; font-size: 12px; color: var(--au-text-secondary); }
</style>
