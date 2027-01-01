<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { BButton, BDateCalendar, BPopover, useLocale, type CalendarValue, type DateRangeValue } from '@buddy-ui/vue'
import { CalendarDays, X } from '@lucide/vue'
import { intlLocale, t } from '../i18n'

const props = defineProps<{ modelValue: DateRangeValue; timeZone: string }>()
const emit = defineEmits<{ 'update:modelValue': [range: DateRangeValue | null] }>()
const { t: buddyText } = useLocale()
const open = ref(false)
const draft = ref<DateRangeValue>({ ...props.modelValue })
const desktopDatePicker = ref(typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true)
let datePickerMedia: MediaQueryList | undefined
function syncDatePickerLayout(event?: MediaQueryListEvent) {
  desktopDatePicker.value = event ? event.matches : Boolean(datePickerMedia?.matches)
}
onMounted(() => {
  datePickerMedia = window.matchMedia('(min-width: 768px)')
  syncDatePickerLayout()
  datePickerMedia.addEventListener('change', syncDatePickerLayout)
})
onUnmounted(() => datePickerMedia?.removeEventListener('change', syncDatePickerLayout))

function todayInZone() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: props.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(Date.now())
  return ['year', 'month', 'day'].map(key => parts.find(p => p.type === key)!.value).join('-')
}
const todayIso = ref(todayInZone())
function shiftIsoDate(iso: string, deltaDays: number): string {
  return new Date(Date.parse(`${iso}T12:00:00Z`) + deltaDays * 86400000).toISOString().slice(0, 10)
}
function previousMonthStart(iso: string): string {
  const year = Number(iso.slice(0, 4))
  const month = Number(iso.slice(5, 7))
  const prevYear = month === 1 ? year - 1 : year
  const prevMonth = month === 1 ? 12 : month - 1
  return `${prevYear}-${String(prevMonth).padStart(2, '0')}-01`
}
const datePickerIsoLabel = computed(() => {
  const { start, end } = props.modelValue
  if (!start) return undefined
  return end && end !== start ? `${start} – ${end}` : start
})
const datePickerReferenceDate = computed<string | undefined>(() => {
  const start = props.modelValue.start
  if (!desktopDatePicker.value) return start || undefined
  if (!start || start.slice(0, 7) === todayIso.value.slice(0, 7)) return previousMonthStart(todayIso.value)
  return start
})
const datePresets = computed(() => {
  const today = todayIso.value
  const yesterday = shiftIsoDate(today, -1)
  const utcDay = new Date(Date.parse(`${today}T12:00:00Z`)).getUTCDay()
  const weekday = (utcDay + 6) % 7
  const thisWeekStart = shiftIsoDate(today, -weekday)
  const lastWeekStart = shiftIsoDate(thisWeekStart, -7)
  const lastWeekEnd = shiftIsoDate(thisWeekStart, -1)
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7))
  const thisMonthStart = `${year}-${String(month).padStart(2, '0')}-01`
  const lastMonthStart = previousMonthStart(today)
  const lastMonthEnd = new Date(Date.UTC(year, month - 1, 0, 12)).toISOString().slice(0, 10)
  return [
    { label: t('昨天'), value: { start: yesterday, end: yesterday } },
    { label: t('本周'), value: { start: thisWeekStart, end: today } },
    { label: t('上周'), value: { start: lastWeekStart, end: lastWeekEnd } },
    { label: t('本月'), value: { start: thisMonthStart, end: today } },
    { label: t('上月'), value: { start: lastMonthStart, end: lastMonthEnd } },
    { label: t('近 {0} 天', { 0: 14 }), value: { start: shiftIsoDate(today, -13), end: today } },
  ]
})

function setOpen(next: boolean) {
  if (next) {
    todayIso.value = todayInZone()
    draft.value = { ...props.modelValue }
  }
  open.value = next
}
function selectDates(value: CalendarValue) {
  if (typeof value !== 'string') draft.value = { ...value }
}
// Leave the end open for a second click. Applying after one click selects just that day.
const range = computed(() => {
  const { start, end } = draft.value
  if (!start || start > todayIso.value || (end && (end < start || end > todayIso.value))) return null
  return { start, end: end || start }
})
function apply() {
  if (!range.value) return
  emit('update:modelValue', range.value)
  open.value = false
}
</script>

<template>
  <div class="usage-date-picker-wrap" :data-active="!!datePickerIsoLabel || undefined">
    <BPopover :open="open" :label="t('自定义')" align="start" :width="desktopDatePicker ? 680 : 372" @update:open="setOpen">
      <template #trigger>
        <BButton
          class="usage-date-trigger" variant="ghost" size="sm" :icon-only="!datePickerIsoLabel"
          :aria-label="datePickerIsoLabel || t('自定义')"
        >
          <span v-if="datePickerIsoLabel">{{ datePickerIsoLabel }}</span>
          <CalendarDays aria-hidden="true" />
        </BButton>
      </template>
      <div class="usage-date-panel">
        <div class="usage-date-presets">
          <BButton v-for="preset in datePresets" :key="preset.label" variant="ghost" size="sm" @click="selectDates(preset.value)">{{ preset.label }}</BButton>
        </div>
        <BDateCalendar
          :model-value="draft" :label="t('自定义')" mode="range" :locale="intlLocale()" :max="todayIso"
          :number-of-months="desktopDatePicker ? 2 : 1"
          v-bind="datePickerReferenceDate ? { referenceDate: datePickerReferenceDate } : {}"
          @update:model-value="selectDates"
        />
        <form class="usage-date-fields" @submit.prevent="apply">
          <label>{{ buddyText('datePicker.start') }}<input v-model="draft.start" type="date" :max="todayIso" required /></label>
          <label>{{ buddyText('datePicker.end') }}<input v-model="draft.end" type="date" :min="draft.start" :max="todayIso" /></label>
          <div class="usage-date-actions">
            <BButton size="sm" @click="open = false">{{ t('取消') }}</BButton>
            <BButton type="submit" size="sm" variant="primary" :disabled="!range">{{ t('应用') }}</BButton>
          </div>
        </form>
      </div>
    </BPopover>
    <BButton v-if="datePickerIsoLabel" variant="ghost" size="sm" icon-only :aria-label="t('清除日期筛选')" @click="emit('update:modelValue', null)">
      <X aria-hidden="true" />
    </BButton>
  </div>
</template>

<style scoped>
.usage-date-picker-wrap {
  -webkit-app-region: no-drag;
  display: inline-flex;
  flex: none;
  border-radius: var(--au-radius-control);
  background: var(--au-surface);
  box-shadow: inset 0 0 0 1px var(--au-line);
  --au-icon-size: 14px;
}
.usage-date-picker-wrap[data-active] { background: var(--au-selection-surface); }
.usage-date-picker-wrap .au-button { min-height: 32px; min-width: 32px; color: var(--au-text-secondary); font-size: 12px; font-variant-numeric: tabular-nums; }
.usage-date-picker-wrap .au-button[data-icon-only] { width: 32px; height: 32px; padding: 0; }
.usage-date-picker-wrap svg { pointer-events: none; }
.usage-date-picker-wrap[data-active] .usage-date-trigger { color: var(--au-accent); }
.usage-date-panel { display: grid; grid-template-columns: 100px minmax(0, 1fr); gap: 10px; --au-calendar-cell: 34px; }
.usage-date-presets { grid-row: span 2; display: flex; flex-direction: column; gap: 4px; padding-right: 10px; border-right: 1px solid var(--au-line); }
.usage-date-presets .au-button { justify-content: flex-start; }
.usage-date-panel .au-date-calendar { width: 100%; padding: 0; border: none; background: transparent; box-shadow: none; }
.usage-date-fields { display: flex; flex-wrap: wrap; align-items: end; gap: 10px; padding-top: 10px; border-top: 1px solid var(--au-line); }
.usage-date-fields label { display: grid; gap: 4px; flex: 1; min-width: 120px; font-size: 12px; color: var(--au-text-secondary); }
.usage-date-fields input { min-width: 0; width: 100%; height: 32px; padding: 4px 8px; border: 1px solid var(--au-line); border-radius: var(--au-radius-control); background: var(--au-surface); color: var(--au-text); }
.usage-date-actions { display: flex; gap: 6px; margin-left: auto; }
@media (max-width: 767px) {
  .usage-date-panel { grid-template-columns: minmax(0, 1fr); }
  .usage-date-presets { grid-row: auto; flex-flow: row wrap; gap: 2px; padding: 0; border: 0; }
  .usage-date-presets .au-button { padding-inline: 6px; }
}
</style>
