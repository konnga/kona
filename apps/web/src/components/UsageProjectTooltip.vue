<script setup lang="ts">
import { t } from '../i18n'
import type { UsageGroup } from '@kona/shared/usage-dashboard'
import { USAGE_AGENT_LABELS } from '@kona/shared/usage-dashboard'
import { usageMoney, usageNumber } from '../usage-presentation'
import AgentIcon from './AgentIcon.vue'
import UsageModelIcon from './UsageModelIcon.vue'

defineProps<{ project: string; source: string; model: UsageGroup; share: string }>()
</script>

<template>
  <div class="usage-project-tooltip" role="tooltip" :aria-label="source + ' ' + model.label + ' ' + share">
    <div class="usage-project-tooltip-heading"><AgentIcon :agent="source" /><UsageModelIcon :model="model.model ?? model.id" /><span>{{ USAGE_AGENT_LABELS[source] ?? source }} · {{ model.label }}</span></div>
    <div class="usage-project-tooltip-values"><strong>{{ usageNumber(model.tokens) }} Token</strong><strong>{{ usageMoney(model) }}</strong></div>
    <p>{{ share }} {{ t('· 占') }} {{ project }} Token</p>
    <p v-if="model.unpricedTokens">{{ usageNumber(model.unpricedTokens) }} {{ t('Token 尚未计价') }}</p>
  </div>
</template>

<style>
.usage-project-tooltip { position: fixed; left: 0; top: 0; z-index: 100; will-change: transform; width: 260px; max-width: calc(100vw - 24px); padding: 11px 12px; border: 1px solid var(--au-line); border-radius: 10px; background: var(--au-picker-surface, var(--au-surface)); color: var(--au-text); font-family: var(--au-font); box-shadow: var(--au-shadow); font-size: 12px; font-variant-numeric: tabular-nums; user-select: none; pointer-events: none; }
.usage-project-tooltip-heading { display: flex; align-items: center; gap: 7px; min-width: 0; }
.usage-project-tooltip-heading > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 550; }
.usage-project-tooltip-values { display: flex; justify-content: space-between; gap: 10px; margin-top: 7px; }
.usage-project-tooltip-values > strong { font-weight: 550; }
.usage-project-tooltip p { margin: 5px 0 0; color: var(--au-text-secondary); font-size: 12px; }
</style>
