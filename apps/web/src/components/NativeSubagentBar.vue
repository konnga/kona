<script setup lang="ts">
import { t } from '../i18n'
import { computed } from 'vue'
import { BScrollArea, BSpinner } from '@buddy-ui/vue'
import { AlertCircle, CheckCircle2, Circle, CircleSlash } from '@lucide/vue'
import type { ConversationAgent } from '@kona/shared/conversation-details'

const props = defineProps<{
  subagents: ConversationAgent[]
  mainRunning?: boolean
}>()

const selected = defineModel<string | null>({ required: true })

const runningSubagents = computed(() => props.subagents.filter(agent => agent.status === 'running'))

function statusIcon(status: string) {
  if (status === 'completed') return CheckCircle2
  if (status === 'errored' || status === 'failed') return AlertCircle
  if (status === 'interrupted' || status === 'cancelled' || status === 'shutdown') return CircleSlash
  return Circle
}

function labelFor(agent: ConversationAgent): string {
  return agent.description || agent.path || agent.id
}

function tooltipFor(agent: ConversationAgent): string {
  const parts = [agent.agentType, labelFor(agent)]
  if (agent.status === 'running' && agent.lastActivity) parts.push(agent.lastActivity)
  return parts.filter(Boolean).join(' · ')
}
</script>

<template>
  <div class="native-subagent-bar" role="region" :aria-label="t('会话代理切换')">
    <BScrollArea orientation="horizontal" :label="t('主会话与子代理列表')" class="native-subagent-scroll">
      <div class="native-subagent-tabs" role="tablist" :aria-label="t('切换主会话或子代理')">
        <button
          type="button"
          role="tab"
          class="subagent-tab"
          :aria-selected="selected === null"
          :data-active="selected === null || undefined"
          @click="selected = null"
        >
          <span class="subagent-tab-dot" :data-running="mainRunning || undefined" aria-hidden="true">
            <BSpinner v-if="mainRunning" :label="t('主会话运行中')" size="sm" />
            <span v-else class="subagent-dot-core" />
          </span>
          <span class="subagent-tab-name">{{ t('主会话') }}</span>
        </button>

        <button
          v-for="agent in subagents"
          :key="agent.id"
          type="button"
          role="tab"
          class="subagent-tab"
          :aria-description="tooltipFor(agent)"
          :aria-selected="selected === agent.id"
          :data-active="selected === agent.id || undefined"
          :data-state="agent.status"
          @click="selected = agent.id"
        >
          <span class="subagent-tab-icon" :data-state="agent.status" aria-hidden="true">
            <BSpinner v-if="agent.status === 'running'" :label="t('子代理运行中')" size="sm" />
            <component :is="statusIcon(agent.status)" v-else />
          </span>
          <span v-if="agent.agentType" class="subagent-tab-type">{{ agent.agentType }}</span>
          <span class="subagent-tab-name">{{ labelFor(agent) }}</span>
          <span v-if="agent.status === 'running' && agent.lastActivity" class="subagent-tab-activity">
            {{ agent.lastActivity }}
          </span>
        </button>
      </div>
    </BScrollArea>
    <span v-if="runningSubagents.length" class="subagent-bar-running-count" aria-live="polite">
      {{ runningSubagents.length }} {{ t('运行中') }}
    </span>
  </div>
</template>

<style scoped>
.native-subagent-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  margin-bottom: 6px;
}
.native-subagent-scroll {
  flex: 1;
  min-width: 0;
}
.native-subagent-tabs {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 1px;
}
.subagent-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  max-width: 280px;
  padding: 3px 9px;
  border: 1px solid var(--au-line);
  border-radius: 999px;
  background: var(--au-surface);
  color: var(--au-text-secondary);
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
}
.subagent-tab:hover {
  border-color: var(--au-control-hover-border, var(--au-line));
  color: var(--au-text);
}
.subagent-tab[data-active] {
  border-color: color-mix(in srgb, var(--au-accent) 48%, var(--au-line));
  background: var(--au-selection-surface);
  color: var(--au-text);
  font-weight: 500;
}
.subagent-tab[data-state='running']:not([data-active]) {
  border-color: color-mix(in srgb, var(--au-accent) 36%, var(--au-line));
  color: var(--au-text);
}
.subagent-tab[data-state='errored'],
.subagent-tab[data-state='failed'] {
  border-color: color-mix(in srgb, var(--au-danger) 40%, var(--au-line));
}
.subagent-tab-dot,
.subagent-tab-icon {
  display: inline-grid;
  place-items: center;
  flex: none;
  width: 13px;
  height: 13px;
  color: var(--au-text-secondary);
}
.subagent-dot-core {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
.subagent-tab[data-active] .subagent-dot-core {
  background: var(--au-accent);
}
.subagent-tab-icon .lucide {
  width: 13px;
  height: 13px;
}
.subagent-tab-icon[data-state='completed'] {
  color: var(--au-success, var(--au-accent));
}
.subagent-tab-icon[data-state='errored'],
.subagent-tab-icon[data-state='failed'] {
  color: var(--au-danger);
}
.subagent-tab-type {
  flex: none;
  color: var(--au-text-secondary);
  font-weight: 500;
}
.subagent-tab-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.subagent-tab-activity {
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--au-text-secondary);
  font-weight: 400;
}
.subagent-tab-activity::before {
  content: '·';
  margin-right: 6px;
}
.subagent-bar-running-count {
  flex: none;
  font-size: 12px;
  color: var(--au-accent);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
@media (max-width: 767px) {
  .subagent-tab {
    min-height: 36px;
    max-width: 220px;
  }
  .subagent-tab-activity {
    display: none;
  }
}
</style>
