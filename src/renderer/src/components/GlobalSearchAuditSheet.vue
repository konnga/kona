<script setup lang="ts">
import { t, liveI18n, intlLocale } from '../i18n'
import { ref, watch } from 'vue'
import { RefreshCw, Search, Shield } from '@lucide/vue'
import { BButton, BScrollArea, BSearchField, BSegmentedControl, BSelectButton, BSheet } from '@buddy-ui/vue'
import type { AgentId, Snapshot } from '../../../shared/protocol'
import type { AuditEntry, AuditKind, GlobalSearchHit } from '../../../shared/platform-governance'

const props = defineProps<{ snapshot: Snapshot; initialTab?: 'search' | 'audit' }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ openSession: [id: string] }>()

const tab = ref<'search' | 'audit'>(props.initialTab ?? 'search')
const query = ref('')
const projectId = ref('all')
const agentId = ref('all')
const hits = ref<GlobalSearchHit[]>([])
const searching = ref(false)

const auditKind = ref<AuditKind | 'all'>('all')
const auditEntries = ref<AuditEntry[]>([])
const loadingAudit = ref(false)

let searchTimer: ReturnType<typeof setTimeout> | undefined

watch(() => props.initialTab, value => { if (value) tab.value = value }, { immediate: true })
watch(open, isOpen => {
  if (isOpen && tab.value === 'audit') void loadAudit()
}, { immediate: true })
watch(tab, next => {
  if (next === 'audit' && open.value) void loadAudit()
})

watch([query, projectId, agentId], () => {
  clearTimeout(searchTimer)
  if (!query.value.trim()) { hits.value = []; return }
  searchTimer = setTimeout(() => { void runSearch() }, 180)
})

async function runSearch() {
  if (!window.desktop?.platformGlobalSearch || !query.value.trim()) return
  searching.value = true
  try {
    hits.value = await window.desktop.platformGlobalSearch(
      query.value.trim(),
      projectId.value === 'all' ? undefined : projectId.value,
      agentId.value === 'all' ? undefined : agentId.value as AgentId,
    )
  } finally {
    searching.value = false
  }
}

async function loadAudit() {
  if (!window.desktop?.platformAuditList) return
  loadingAudit.value = true
  try {
    auditEntries.value = await window.desktop.platformAuditList(150, auditKind.value === 'all' ? undefined : auditKind.value)
  } finally {
    loadingAudit.value = false
  }
}

watch(auditKind, () => { if (open.value && tab.value === 'audit') void loadAudit() })

function jumpTo(sessionId: string) {
  open.value = false
  emit('openSession', sessionId)
}

const kindLabels: Record<string, string> = liveI18n(() => ({
  approval: t('审批'),
  tool: t('运行'),
  gate: t('门禁'),
  worktree: 'Worktree',
  handoff: t('移交'),
  compare: t('对比'),
  schedule: t('定时'),
  rules: t('规则'),
}))

const outcomeLabels: Record<string, string> = liveI18n(() => ({
  allowed: t('已允许'),
  denied: t('已拒绝'),
  'auto-allowed': t('策略放行'),
  passed: t('通过'),
  failed: t('失败'),
  info: t('记录'),
}))
</script>

<template>
  <BSheet v-model:open="open" :title="t('全局检索与操作审计')" description="" side="right">
    <div class="global-sheet">
      <BSegmentedControl
        v-model="tab"
        :label="t('检索或审计')"
        :options="[{ value: 'search', label: t('全局全文搜索') }, { value: 'audit', label: t('操作审计日志') }]"
      />

      <template v-if="tab === 'search'">
        <div class="global-filters">
          <BSearchField v-model="query" :label="t('全局搜索')" hidden-label :placeholder="t('输入报错信息、文件名、关键词或命令…')" />
          <div class="global-filter-row">
            <BSelectButton
              v-model="projectId"
              :label="t('项目筛选')"
              :options="[{ value: 'all', label: t('所有项目') }, ...snapshot.projects.map(p => ({ value: p.id, label: p.name }))]"
            />
            <BSelectButton
              v-model="agentId"
              :label="t('Agent 筛选')"
              :options="[{ value: 'all', label: t('所有 Agent') }, ...snapshot.agents.filter(a => a.supported).map(a => ({ value: a.id, label: a.name }))]"
            />
          </div>
        </div>
        <BScrollArea :label="t('搜索结果')" class="global-scroll">
          <p v-if="!query.trim()" class="muted"><Search aria-hidden="true" class="inline-icon" />{{ t('输入关键词开始跨会话全文检索。') }}</p>
          <p v-else-if="!searching && !hits.length" class="muted">{{ t('没有找到匹配的会话记录。') }}</p>
          <div v-else class="settings-card">
            <button v-for="hit in hits" :key="hit.itemId" type="button" class="global-hit-row" @click="jumpTo(hit.sessionId)">
              <div class="global-hit-head">
                <strong>{{ hit.sessionTitle }}</strong>
                <span class="muted">{{ hit.projectName }} · {{ hit.agentId }} · {{ new Date(hit.createdAt).toLocaleString(intlLocale()) }}</span>
              </div>
              <p class="global-hit-excerpt">{{ hit.excerpt }}</p>
            </button>
          </div>
        </BScrollArea>
      </template>

      <template v-else>
        <div class="global-audit-bar">
          <BSelectButton
            v-model="auditKind"
            :label="t('事件类型')"
            :options="[
              { value: 'all', label: t('全部类型') },
              { value: 'approval', label: t('审批决策') },
              { value: 'gate', label: t('质量门禁') },
              { value: 'worktree', label: t('Worktree / 集成') },
              { value: 'handoff', label: t('跨 Agent 移交') },
              { value: 'compare', label: t('并行对比') },
              { value: 'schedule', label: t('定时任务') },
              { value: 'rules', label: t('规则同步') },
              { value: 'tool', label: t('会话运行') },
            ]"
          />
          <BButton size="sm" variant="ghost" :disabled="loadingAudit" @click="loadAudit"><RefreshCw aria-hidden="true" />{{ t('刷新') }}</BButton>
        </div>
        <BScrollArea :label="t('审计日志')" class="global-scroll">
          <p v-if="!loadingAudit && !auditEntries.length" class="muted"><Shield aria-hidden="true" class="inline-icon" />{{ t('暂无审计记录。') }}</p>
          <div v-else class="settings-card">
            <div v-for="entry in auditEntries" :key="entry.id" class="audit-row">
              <div class="audit-row-top">
                <span class="audit-kind">{{ kindLabels[entry.kind] ?? entry.kind }}</span>
                <strong>{{ entry.action }}</strong>
                <span class="audit-outcome" :data-outcome="entry.outcome">{{ outcomeLabels[entry.outcome] ?? entry.outcome }}</span>
                <span class="muted audit-time">{{ new Date(entry.timestamp).toLocaleString(intlLocale()) }}</span>
              </div>
              <p v-if="entry.target" class="audit-target">{{ entry.target }}</p>
              <p v-if="entry.detail" class="muted audit-detail">{{ entry.detail }}</p>
              <BButton v-if="entry.sessionId" size="sm" variant="ghost" class="audit-jump" @click="jumpTo(entry.sessionId)">{{ t('打开关联会话') }}</BButton>
            </div>
          </div>
        </BScrollArea>
      </template>
    </div>
  </BSheet>
</template>

<style scoped>
.global-sheet { display: flex; flex-direction: column; gap: 14px; height: 100%; min-height: 0; }
.global-filters { display: grid; gap: 8px; }
.global-filter-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.global-audit-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.global-scroll { flex: 1; min-height: 0; }
.inline-icon { width: 14px; height: 14px; margin-right: 6px; vertical-align: -2px; }
.global-hit-row {
  display: grid; gap: 4px; width: 100%; padding: 12px 14px;
  border: 0; border-bottom: 1px solid var(--au-line);
  background: transparent; color: var(--au-text); text-align: left; cursor: pointer;
}
.global-hit-row:last-child { border-bottom: 0; }
.global-hit-row:hover { background: var(--au-selection-surface); }
.global-hit-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px; font-size: 13px; }
.global-hit-head .muted { font-size: 12px; }
.global-hit-excerpt { margin: 0; font-size: 12px; color: var(--au-text-secondary); overflow-wrap: anywhere; }
.audit-row { display: grid; gap: 4px; padding: 11px 14px; border-bottom: 1px solid var(--au-line); }
.audit-row:last-child { border-bottom: 0; }
.audit-row-top { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 13px; }
.audit-kind { padding: 1px 6px; border-radius: 5px; background: var(--au-surface-muted); font-size: 12px; color: var(--au-text-secondary); }
.audit-outcome { padding: 1px 7px; border-radius: 999px; font-size: 12px; background: var(--au-surface-muted); }
.audit-outcome[data-outcome='allowed'], .audit-outcome[data-outcome='passed'], .audit-outcome[data-outcome='auto-allowed'] { background: color-mix(in srgb, var(--au-success) 14%, transparent); color: var(--au-success); }
.audit-outcome[data-outcome='denied'], .audit-outcome[data-outcome='failed'] { background: color-mix(in srgb, var(--au-danger) 14%, transparent); color: var(--au-danger); }
.audit-time { margin-left: auto; font-size: 12px; }
.audit-target { margin: 0; font: 12px var(--au-font-mono); color: var(--au-text); overflow-wrap: anywhere; }
.audit-detail { margin: 0; font-size: 12px; }
.audit-jump { justify-self: start; }
</style>
