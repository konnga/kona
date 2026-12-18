<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import { computed, ref } from 'vue'
import { BButton, BPopover } from '@buddy-ui/vue'
import { Check, ChevronDown, Compass, Shield, ShieldAlert, Zap } from '@lucide/vue'
import type { ExecutionMode } from '../../../shared/protocol'

const props = defineProps<{
  disabled?: boolean
}>()

const mode = defineModel<ExecutionMode>({ required: true })
const open = ref(false)

const OPTIONS: ReadonlyArray<{
  value: ExecutionMode
  shortLabel: string
  label: string
  description: string
  danger?: boolean
}> = liveI18n(() => ([
  { value: 'default', shortLabel: t('审批'), label: t('默认审批'), description: t('写入和执行命令前逐项确认') },
  { value: 'plan', shortLabel: t('规划'), label: t('只读规划'), description: t('仅分析与规划，拦截写入和命令') },
  { value: 'auto', shortLabel: t('自动'), label: t('自动批准'), description: t('沙箱内自动放行，保留只读目录保护') },
  { value: 'full-access', shortLabel: t('完全访问'), label: t('完全访问'), description: t('解除沙箱限制，免审批直接执行'), danger: true },
]))

const current = computed(() => OPTIONS.find(o => o.value === mode.value) ?? OPTIONS[0]!)

function iconFor(value: ExecutionMode) {
  if (value === 'plan') return Compass
  if (value === 'auto') return Zap
  if (value === 'full-access') return ShieldAlert
  return Shield
}

function choose(value: ExecutionMode) {
  mode.value = value
  open.value = false
}
</script>

<template>
  <BPopover v-model:open="open" :label="t('权限控制')" side="top" align="start" :width="292">
    <template #trigger>
      <BButton
        variant="ghost"
        size="sm"
        class="composer-mode-trigger"
        :data-mode="mode"
        :data-open="open || undefined"
        :disabled="props.disabled"
        :aria-label="t('权限控制：{0}', { 0: current.label })"
        :data-composer-hint="t('权限：{0} · Shift+Tab 切换', { 0: current.label })"
      >
        <component :is="iconFor(mode)" class="composer-mode-trigger-icon" aria-hidden="true" />
        <span>{{ current.shortLabel }}</span>
        <ChevronDown class="composer-mode-chevron" aria-hidden="true" />
      </BButton>
    </template>
    <div class="composer-mode-popover">
      <div class="composer-mode-head">
        <span>{{ t('权限控制') }}</span>
        <kbd class="composer-mode-kbd">⇧Tab</kbd>
      </div>
      <div class="composer-mode-menu" role="listbox" :aria-label="t('选择权限模式')">
        <template v-for="opt in OPTIONS" :key="opt.value">
          <div v-if="opt.danger" class="composer-mode-divider" role="separator" />
          <button
            type="button"
            role="option"
            class="composer-mode-option"
            :data-mode="opt.value"
            :data-danger="opt.danger || undefined"
            :aria-selected="mode === opt.value"
            :data-selected="mode === opt.value || undefined"
            @click="choose(opt.value)"
          >
            <span class="composer-mode-opt-badge" aria-hidden="true">
              <component :is="iconFor(opt.value)" class="composer-mode-opt-icon" />
            </span>
            <div class="composer-mode-opt-body">
              <strong>{{ opt.label }}</strong>
              <span>{{ opt.description }}</span>
            </div>
            <Check v-if="mode === opt.value" class="composer-mode-check" aria-hidden="true" />
          </button>
        </template>
      </div>
    </div>
  </BPopover>
</template>

<style scoped>
.composer-mode-trigger {
  gap: 5px;
  padding-inline: 8px;
  color: var(--au-text-secondary);
}
.composer-mode-trigger-icon {
  width: 15px;
  height: 15px;
  flex: none;
}
.composer-mode-chevron {
  width: 14px;
  height: 14px;
  color: var(--au-text-secondary);
  opacity: 0.75;
  flex: none;
  transition: transform var(--au-duration) var(--au-ease);
}
.composer-mode-trigger[data-open] .composer-mode-chevron {
  transform: rotate(180deg);
}
.composer-mode-trigger.au-button[data-mode='plan'] {
  color: var(--au-accent);
  background: color-mix(in srgb, var(--au-accent) 10%, transparent);
}
.composer-mode-trigger.au-button[data-mode='auto'] {
  color: var(--au-warning, #d97706);
  background: color-mix(in srgb, var(--au-warning, #d97706) 11%, transparent);
}
.composer-mode-trigger.au-button[data-mode='full-access'] {
  color: var(--au-danger);
  background: color-mix(in srgb, var(--au-danger) 12%, transparent);
}
.composer-mode-popover {
  margin: -10px;
  display: grid;
  gap: 4px;
}
.composer-mode-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 8px 6px;
  border-bottom: 1px solid var(--au-line);
  font-size: 11.5px;
  font-weight: 600;
  color: var(--au-text-secondary);
}
.composer-mode-kbd {
  font-family: var(--au-font-sans, inherit);
  font-size: 10.5px;
  font-weight: 500;
  line-height: 1.4;
  padding: 0 5px;
  border-radius: 5px;
  border: 1px solid var(--au-line);
  background: var(--au-surface-muted);
  color: var(--au-text-tertiary);
}
.composer-mode-menu {
  display: grid;
  gap: 2px;
}
.composer-mode-divider {
  height: 1px;
  margin: 3px 6px;
  background: var(--au-line);
}
.composer-mode-option {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 7px 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--au-text);
  text-align: left;
  cursor: pointer;
  transition: background-color 120ms ease;
}
.composer-mode-option:hover {
  background: var(--au-menu-hover);
}
.composer-mode-option[data-selected] {
  background: var(--au-selection-surface);
}
.composer-mode-option[data-danger]:hover {
  background: color-mix(in srgb, var(--au-danger) 8%, transparent);
}
.composer-mode-option[data-danger][data-selected] {
  background: color-mix(in srgb, var(--au-danger) 12%, transparent);
}
.composer-mode-opt-badge {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  flex: none;
  border-radius: 7px;
  background: var(--au-surface-muted);
  color: var(--au-text-secondary);
}
.composer-mode-option[data-selected] .composer-mode-opt-badge {
  background: color-mix(in srgb, var(--au-accent) 14%, var(--au-surface));
  color: var(--au-accent);
}
.composer-mode-option[data-mode='auto'][data-selected] .composer-mode-opt-badge {
  background: color-mix(in srgb, var(--au-warning, #d97706) 15%, var(--au-surface));
  color: var(--au-warning, #d97706);
}
.composer-mode-option[data-danger] .composer-mode-opt-badge {
  background: color-mix(in srgb, var(--au-danger) 10%, var(--au-surface));
  color: var(--au-danger);
}
.composer-mode-option[data-danger] .composer-mode-opt-body strong {
  color: var(--au-danger);
}
.composer-mode-opt-icon {
  width: 14px;
  height: 14px;
}
.composer-mode-opt-body {
  display: grid;
  gap: 1px;
  flex: 1;
  min-width: 0;
}
.composer-mode-opt-body strong {
  font-size: 12.5px;
  font-weight: 550;
  line-height: 1.3;
  color: var(--au-text);
}
.composer-mode-opt-body span {
  font-size: 11.5px;
  line-height: 1.35;
  color: var(--au-text-secondary);
}
.composer-mode-check {
  width: 14px;
  height: 14px;
  flex: none;
  color: var(--au-accent);
}
.composer-mode-option[data-danger] .composer-mode-check {
  color: var(--au-danger);
}
</style>
