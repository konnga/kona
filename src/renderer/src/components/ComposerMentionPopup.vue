<script setup lang="ts">
import { t } from '../i18n'
import { computed, nextTick, ref, watch } from 'vue'
import { FileCode2, MessageSquare, Sparkles, X } from '@lucide/vue'
import { BButton, BScrollArea, BSegmentedControl } from '@buddy-ui/vue'
import type { AgentId, Snapshot } from '../../../shared/protocol'
import { agentCanStart } from '../../../shared/agent-setup'
import { platformSettingsState } from '../platform-governance'
import AgentIcon from './AgentIcon.vue'

const props = defineProps<{
  open: boolean
  query: string
  workspaceId: string
  activeSessionId?: string
  snapshot: Snapshot
  canDelegate: boolean
}>()
const emit = defineEmits<{
  close: []
  insertFile: [path: string]
  insertSnippet: [content: string]
  insertSession: [payload: { id: string; title: string; agentId: string }]
  delegateAgent: [agentId: AgentId]
}>()

const tab = ref<'files' | 'snippets' | 'sessions' | 'agents'>('files')
const files = ref<string[]>([])
const loadingFiles = ref(false)
const activeIndex = ref(0)
const listHost = ref<HTMLElement>()
let searchTimer: ReturnType<typeof setTimeout> | undefined

const readyAgents = computed(() =>
  props.snapshot.agents.filter(a => a.supported && a.transport !== 'application' && agentCanStart(a)),
)

const filteredAgents = computed(() => {
  const q = props.query.trim().toLowerCase()
  if (!q) return readyAgents.value
  return readyAgents.value.filter(a => a.name.toLowerCase().includes(q) || a.id.toLowerCase().includes(q))
})

const filteredSnippets = computed(() => {
  const q = props.query.trim().toLowerCase()
  const list = platformSettingsState.value.promptSnippets
  if (!q) return list
  return list.filter(s => s.name.toLowerCase().includes(q) || s.content.toLowerCase().includes(q) || s.tags.some(t => t.toLowerCase().includes(q)))
})

const filteredSessions = computed(() => {
  const q = props.query.trim().toLowerCase()
  const projectMap = new Map(props.snapshot.projects.map(p => [p.id, p.name]))
  return [...props.snapshot.sessions]
    .filter(s => !s.archived && s.id !== props.activeSessionId)
    .filter(s => !q || `${s.title} ${s.agentId} ${projectMap.get(s.projectId) ?? ''}`.toLowerCase().includes(q))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 12)
    .map(s => ({ ...s, projectName: projectMap.get(s.projectId) ?? '' }))
})

watch([() => props.open, () => props.query, () => props.workspaceId, tab], () => {
  clearTimeout(searchTimer)
  if (!props.open || tab.value !== 'files' || !props.workspaceId || !window.desktop?.searchFiles) return
  searchTimer = setTimeout(async () => {
    loadingFiles.value = true
    try {
      const result = await window.desktop!.searchFiles(props.workspaceId, props.query.trim() || '.')
      files.value = result.paths.slice(0, 12)
    } catch {
      files.value = []
    } finally {
      loadingFiles.value = false
    }
  }, 120)
}, { immediate: true })

const availableTabs = computed<('files' | 'snippets' | 'sessions' | 'agents')[]>(() => [
  'files', 'snippets', 'sessions', ...(props.canDelegate ? ['agents' as const] : []),
])

const activeCount = computed(() => {
  if (tab.value === 'files') return files.value.length
  if (tab.value === 'snippets') return filteredSnippets.value.length
  if (tab.value === 'sessions') return filteredSessions.value.length
  return filteredAgents.value.length
})

watch([() => props.open, () => props.query, tab, activeCount], () => {
  activeIndex.value = activeCount.value > 0 ? Math.min(activeIndex.value, activeCount.value - 1) : 0
})

watch([() => props.open, () => props.query, tab], () => {
  activeIndex.value = 0
})

function scrollActiveIntoView() {
  void nextTick(() => {
    const active = listHost.value?.querySelector<HTMLElement>('.mention-row[data-active]')
    active?.scrollIntoView({ block: 'nearest' })
  })
}

function move(delta: number): void {
  const count = activeCount.value
  if (!count) return
  activeIndex.value = (activeIndex.value + delta + count) % count
  scrollActiveIntoView()
}

function nextTab(delta = 1): void {
  const list = availableTabs.value
  if (!list.length) return
  const current = list.indexOf(tab.value)
  tab.value = list[(current + delta + list.length) % list.length]!
}

function selectActive(): boolean {
  const index = activeIndex.value
  if (tab.value === 'files') {
    const path = files.value[index]
    if (!path) return false
    emit('insertFile', path)
    return true
  }
  if (tab.value === 'snippets') {
    const item = filteredSnippets.value[index]
    if (!item) return false
    emit('insertSnippet', item.content)
    return true
  }
  if (tab.value === 'sessions') {
    const item = filteredSessions.value[index]
    if (!item) return false
    emit('insertSession', { id: item.id, title: item.title, agentId: item.agentId })
    return true
  }
  const agent = filteredAgents.value[index]
  if (!agent) return false
  emit('delegateAgent', agent.id)
  return true
}

function hasItems(): boolean {
  return activeCount.value > 0
}

defineExpose({ move, nextTab, selectActive, hasItems })
</script>

<template>
  <div v-if="open" class="mention-popup settings-card" role="dialog" :aria-label="t('快捷引用菜单')">
    <header class="mention-popup-head">
      <BSegmentedControl
        v-model="tab"
        :label="t('引用类型')"
        :options="[
          { value: 'files', label: t('文件') },
          { value: 'snippets', label: t('提示词片段') },
          { value: 'sessions', label: t('历史会话') },
          ...(canDelegate ? [{ value: 'agents', label: t('委派子 Agent') }] : []),
        ]"
      />
      <BButton size="sm" variant="ghost" icon-only :aria-label="t('关闭引用菜单')" @click="emit('close')"><X aria-hidden="true" /></BButton>
    </header>
    <div ref="listHost">
    <BScrollArea :label="t('引用候选项')" class="mention-popup-list">
      <template v-if="tab === 'files'">
        <p v-if="!workspaceId" class="muted mention-empty">{{ t('请先选择项目或打开会话以搜索文件。') }}</p>
        <p v-else-if="loadingFiles" class="muted mention-empty">{{ t('正在检索项目文件…') }}</p>
        <p v-else-if="!files.length" class="muted mention-empty">{{ t('没有匹配的项目文件。') }}</p>
        <button v-for="(path, idx) in files" :key="path" type="button" class="mention-row" :data-active="idx === activeIndex || undefined" @mouseenter="activeIndex = idx" @mousedown.prevent @click="emit('insertFile', path)">
          <FileCode2 aria-hidden="true" />
          <code>{{ path }}</code>
        </button>
      </template>

      <template v-else-if="tab === 'snippets'">
        <p v-if="!filteredSnippets.length" class="muted mention-empty">{{ t('没有匹配的提示词片段（可在「设置 → 通用」添加）。') }}</p>
        <button v-for="(item, idx) in filteredSnippets" :key="item.id" type="button" class="mention-row" :data-active="idx === activeIndex || undefined" @mouseenter="activeIndex = idx" @mousedown.prevent @click="emit('insertSnippet', item.content)">
          <Sparkles aria-hidden="true" />
          <div>
            <strong>{{ item.name }}</strong>
            <span class="muted">{{ item.content.slice(0, 90) }}</span>
          </div>
        </button>
      </template>

      <template v-else-if="tab === 'sessions'">
        <p v-if="!filteredSessions.length" class="muted mention-empty">{{ t('没有匹配的历史会话。') }}</p>
        <button v-for="(s, idx) in filteredSessions" :key="s.id" type="button" class="mention-row" :data-active="idx === activeIndex || undefined" @mouseenter="activeIndex = idx" @mousedown.prevent @click="emit('insertSession', { id: s.id, title: s.title, agentId: s.agentId })">
          <MessageSquare aria-hidden="true" />
          <div>
            <strong>{{ s.title }}</strong>
            <span class="muted">{{ s.projectName }} · {{ s.agentId }}</span>
          </div>
        </button>
      </template>

      <template v-else>
        <p v-if="!filteredAgents.length" class="muted mention-empty">{{ t('没有可用的已就绪子 Agent。') }}</p>
        <button v-for="(agent, idx) in filteredAgents" :key="agent.id" type="button" class="mention-row" :data-active="idx === activeIndex || undefined" @mouseenter="activeIndex = idx" @mousedown.prevent @click="emit('delegateAgent', agent.id)">
          <AgentIcon :agent="agent.id" class="mention-agent-icon" />
          <div>
            <strong>{{ agent.name }}</strong>
            <span class="muted">{{ t('派发只读分析或独立 Worktree 子任务') }}</span>
          </div>
        </button>
      </template>
    </BScrollArea>
    </div>
  </div>
</template>

<style scoped>
.mention-popup {
  display: grid; gap: 6px; padding: 8px; margin-bottom: 6px;
  box-shadow: 0 6px 20px color-mix(in srgb, var(--au-text) 10%, transparent);
}
.mention-popup-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.mention-popup-list { max-height: 210px; }
.mention-empty { margin: 8px; font-size: 12px; }
.mention-row {
  display: flex; align-items: center; gap: 8px; width: 100%;
  padding: 7px 10px; border: 0; border-radius: 7px;
  background: transparent; color: var(--au-text); text-align: left; font-size: 13px; cursor: pointer;
}
.mention-row:hover,
.mention-row[data-active] { background: var(--au-selection-surface); }
.mention-row svg { width: 14px; height: 14px; flex: none; color: var(--au-text-secondary); }
.mention-row .mention-agent-icon { --au-icon-size: 16px; width: 16px; height: 16px; flex: none; }
.mention-row code { font: 12px var(--au-font-mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mention-row > div { display: grid; gap: 2px; min-width: 0; }
.mention-row > div > span { font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
