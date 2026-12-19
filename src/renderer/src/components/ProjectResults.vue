<script setup lang="ts">
import { t, liveI18n, intlLocale } from '../i18n'
import { computed } from 'vue'
import { ChevronRight, ClipboardCheck, Clock3 } from '@lucide/vue'
import { BButton, BContentUnavailable, BScrollArea } from '@buddy-ui/vue'
import type { Snapshot } from '../../../shared/protocol'
import type { TaskRun } from '../../../shared/tasks'

const props = defineProps<{ projectId: string; snapshot: Snapshot }>()
const emit = defineEmits<{ open: [sessionId: string, runId: string] }>()
const states = liveI18n(() => ({ running: t('正在执行'), completed: t('已完成'), cancelled: t('已停止'), failed: t('失败') }))
const statusTone = (status: TaskRun['status']) => status === 'completed' ? 'success' : status === 'running' ? 'accent' : status === 'failed' ? 'danger' : 'neutral'
const results = computed(() => {
  const sessions = new Map(props.snapshot.sessions.filter(session => session.projectId === props.projectId).map(session => [session.id, session]))
  return (props.snapshot.latestRuns ?? []).flatMap(run => {
    const session = sessions.get(run.sessionId)
    return session ? [{ run, title: session.title }] : []
  })
})
</script>
<template>
  <BScrollArea class="session-results" :class="{ 'is-empty': !results.length }" :label="t('项目执行结果')">
    <div class="result-context">
      <div v-if="!results.length" class="result-empty-wrap">
        <BContentUnavailable class="result-empty" :title="t('此项目尚无执行记录。')">
          <template #icon><ClipboardCheck aria-hidden="true" /></template>
        </BContentUnavailable>
      </div>
      <div v-else class="project-results-list">
        <BButton v-for="{ run, title } in results" :key="run.id" class="project-result-row" variant="ghost" @click="emit('open', run.sessionId, run.id)">
          <span class="project-result-main">
            <strong class="project-result-title">{{ title }}</strong>
            <span class="project-result-meta">
              <span class="sheet-pill project-result-status" :data-tone="statusTone(run.status)">{{ states[run.status] }}</span>
              <time class="project-result-time"><Clock3 aria-hidden="true" />{{ new Date(run.startedAt).toLocaleString(intlLocale()) }}</time>
            </span>
          </span>
          <ChevronRight aria-hidden="true" class="project-result-chevron" />
        </BButton>
      </div>
    </div>
  </BScrollArea>
</template>
<style>
.project-results-list {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--au-line);
  border-radius: 12px;
  background: var(--au-surface);
  overflow: hidden;
}
.project-result-row.au-button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  height: auto;
  min-height: 54px;
  padding: 11px 14px;
  border-radius: 0;
  border-bottom: 1px solid var(--au-line);
  text-align: left;
  white-space: normal;
}
.project-result-row.au-button:last-child { border-bottom: 0; }
.project-result-row.au-button:hover:not(:disabled) { background: var(--au-item-hover); }
.project-result-main {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
  flex: 1;
}
.project-result-title {
  font-size: 13.5px;
  font-weight: 550;
  color: var(--au-text);
  overflow-wrap: anywhere;
}
.project-result-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.project-result-status { font-size: 11px; padding: 1px 7px; }
.project-result-time {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--au-text-secondary);
  font-variant-numeric: tabular-nums;
}
.project-result-time svg { width: 12px; height: 12px; opacity: 0.78; }
.project-result-chevron { width: 15px; height: 15px; color: var(--au-text-secondary); flex: none; opacity: 0.7; }
</style>
