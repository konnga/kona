<script setup lang="ts">
import { t } from '../i18n'
import { computed, onMounted, reactive, ref } from 'vue'
import { ChevronDown, ChevronRight, FolderGit2, GitBranch, MessageSquare, RefreshCw, Trash2 } from '@lucide/vue'
import { BAlert, BButton, BCheckbox, BScrollArea, BSelectButton, BTooltip } from '@buddy-ui/vue'
import type { Snapshot } from '@kona/shared/protocol'
import type { WorktreeRecord } from '@kona/shared/platform-governance'
import { useAppToast } from '../toast'
import TopologyBranches from './TopologyBranches.vue'

defineProps<{ snapshot: Snapshot; available: boolean }>()
const emit = defineEmits<{ openSession: [id: string]; changed: [] }>()
const toast = useAppToast()

const records = ref<WorktreeRecord[]>([])
const loading = ref(false)
const error = ref('')
const projectFilter = ref('all')
const onlyCleanable = ref(false)
const deleteBranch = ref(true)
const busy = reactive(new Set<string>())

function failure(cause: unknown, fallback: string): string {
  if (!(cause instanceof Error)) return fallback
  return cause.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '').trim() || fallback
}

async function refresh() {
  if (!window.desktop?.platformWorktrees) return
  loading.value = true
  error.value = ''
  try {
    records.value = await window.desktop.platformWorktrees()
  } catch (cause) {
    error.value = failure(cause, t('无法读取 Worktree 列表。'))
  } finally {
    loading.value = false
  }
}

interface WorktreeProject {
  id: string
  name: string
  main?: WorktreeRecord
  copies: WorktreeRecord[]
}

const projects = computed(() => {
  const groups = new Map<string, WorktreeProject>()
  for (const item of records.value) {
    if (projectFilter.value !== 'all' && item.projectId !== projectFilter.value) continue
    if (onlyCleanable.value && !canPrune(item)) continue
    let group = groups.get(item.projectId)
    if (!group) {
      group = { id: item.projectId, name: item.projectName, copies: [] }
      groups.set(item.projectId, group)
    }
    if (item.isMain) group.main = item
    else group.copies.push(item)
  }
  // Show projects with linked copies first, preserving project order within each set.
  return [...groups.values()].sort((a, b) => Number(a.copies.length === 0) - Number(b.copies.length === 0))
})

const collapsed = reactive(new Set<string>())
function toggleProject(id: string) {
  if (collapsed.has(id)) collapsed.delete(id)
  else collapsed.add(id)
}

function pruneBlockReason(item: WorktreeRecord): string {
  if (item.isMain) return t('不能删除项目主工作目录。')
  if (item.sessionState && !['idle', 'error'].includes(item.sessionState)) return t('该 Worktree 关联的会话仍在运行，请先停止。')
  if (item.hasActiveTerminal) return t('该 Worktree 仍有活动终端，请先关闭终端。')
  if (item.dirty) return t('该 Worktree 包含未提交改动，请先处理或提交后再清理。')
  return ''
}

function canPrune(item: WorktreeRecord): boolean {
  return !pruneBlockReason(item)
}

async function prune(item: WorktreeRecord) {
  if (!window.desktop?.platformPruneWorktree || busy.has(item.path)) return
  busy.add(item.path)
  error.value = ''
  try {
    const result = await window.desktop.platformPruneWorktree(item.projectId, item.path, deleteBranch.value)
    toast.notify({ title: result.message, tone: 'success', duration: 3500 })
    await refresh()
    emit('changed')
  } catch (cause) {
    error.value = failure(cause, t('清理 Worktree 失败。'))
  } finally {
    busy.delete(item.path)
  }
}

onMounted(() => { void refresh() })
</script>

<template>
  <div class="worktree-panel">
    <div class="worktree-toolbar">
      <div class="worktree-toolbar-filters">
        <BSelectButton
          v-model="projectFilter"
          :label="t('按项目筛选')"
          :options="[{ value: 'all', label: t('所有项目') }, ...snapshot.projects.map(p => ({ value: p.id, label: p.name }))]"
        />
        <BCheckbox v-model="onlyCleanable" :label="t('仅可清理')" />
        <BCheckbox v-model="deleteBranch" :label="t('同时删分支')" />
      </div>
      <BButton class="worktree-refresh" size="sm" variant="ghost" :aria-label="t('刷新')" :disabled="loading" @click="refresh">
        <RefreshCw aria-hidden="true" /><span>{{ t('刷新') }}</span>
      </BButton>
    </div>

    <BAlert v-if="error" tone="danger" :title="error" closable :close-label="t('关闭')" @close="error = ''" />

    <BScrollArea :label="t('Worktree 列表')" class="worktree-scroll">
      <p v-if="!loading && !projects.length" class="muted">{{ t('没有符合条件的 Worktree。') }}</p>
      <div v-else class="worktree-projects">
        <section
          v-for="(project, index) in projects"
          :key="project.id"
          class="worktree-project"
          :class="{ linked: project.copies.length, expanded: project.copies.length && !collapsed.has(project.id) }"
          :aria-label="project.name"
        >
          <header class="worktree-root worktree-node" :aria-label="project.main ? t('主目录') : project.name">
            <div class="worktree-title-line">
              <FolderGit2 aria-hidden="true" />
              <strong>{{ project.name }}</strong>
              <BButton
                v-if="project.copies.length"
                class="worktree-toggle"
                variant="ghost"
                size="sm"
                :aria-label="t('展开或收起 ') + project.name + ' Worktree'"
                :aria-expanded="!collapsed.has(project.id)"
                @click="toggleProject(project.id)"
              >
                {{ project.copies.length }}
                <ChevronRight v-if="collapsed.has(project.id)" aria-hidden="true" />
                <ChevronDown v-else aria-hidden="true" />
              </BButton>
            </div>
            <template v-if="project.main && (!project.copies.length || !collapsed.has(project.id))">
              <div class="worktree-title-line">
                <GitBranch aria-hidden="true" />
                <code>{{ project.main.branch }}</code>
                <code class="worktree-commit">{{ project.main.commit }}</code>
                <span v-if="project.main.sessionArchived" class="worktree-pill">{{ t('关联会话已归档') }}</span>
              </div>
              <span class="worktree-path">{{ project.main.path }}</span>
              <BButton
                v-if="project.main.sessionId"
                class="worktree-session"
                size="sm"
                variant="ghost"
                :aria-label="t('打开会话') + ' ' + (project.main.sessionTitle || project.name)"
                @click="emit('openSession', project.main.sessionId)"
              >
                <MessageSquare aria-hidden="true" />{{ project.main.sessionTitle || t('打开会话') }}
              </BButton>
            </template>
          </header>
          <TopologyBranches
            v-if="project.copies.length && !collapsed.has(project.id)"
            v-slot="{ item }"
            :items="project.copies"
            :item-key="item => item.path"
            :style="{ '--flow-phase': -index * 1.2 + 's' }"
          >
            <div class="worktree-node worktree-copy">
              <div class="worktree-title-line">
                <GitBranch aria-hidden="true" />
                <code>{{ item.branch }}</code>
                <code class="worktree-commit">{{ item.commit }}</code>
                <span v-if="item.prunable" class="worktree-pill warn">{{ t('已失效') }}</span>
                <span v-else-if="item.dirty" class="worktree-pill warn">{{ item.dirtyCount }} {{ t('处未提交') }}</span>
                <span v-else class="worktree-pill ok">{{ t('干净') }}</span>
                <span v-if="item.hasActiveTerminal" class="worktree-pill warn">{{ t('活动终端') }}</span>
                <span v-if="item.sessionArchived" class="worktree-pill">{{ t('关联会话已归档') }}</span>
                <span v-else-if="!item.sessionId" class="worktree-pill">{{ t('孤立副本') }}</span>
              </div>
              <span class="worktree-path">{{ item.path }}</span>
              <BButton
                v-if="item.sessionId"
                class="worktree-session"
                size="sm"
                variant="ghost"
                :aria-label="t('打开会话') + ' ' + (item.sessionTitle || item.branch)"
                @click="emit('openSession', item.sessionId)"
              >
                <MessageSquare aria-hidden="true" />{{ item.sessionTitle || t('打开会话') }}
              </BButton>
              <BTooltip :text="pruneBlockReason(item)" :disabled="canPrune(item)">
                <span class="worktree-prune">
                  <BButton
                    size="sm"
                    variant="ghost"
                    :aria-description="pruneBlockReason(item) || undefined"
                    :disabled="!available || !canPrune(item) || busy.has(item.path)"
                    @click="prune(item)"
                  >
                    <Trash2 aria-hidden="true" />{{ busy.has(item.path) ? t('清理中…') : t('清理') }}
                  </BButton>
                </span>
              </BTooltip>
            </div>
          </TopologyBranches>
        </section>
      </div>
    </BScrollArea>
  </div>
</template>

<style scoped>
.worktree-panel { display: flex; flex-direction: column; gap: 14px; flex: 1; min-height: 0; container-type: inline-size; }
.worktree-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.worktree-toolbar-filters { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; min-width: 0; }
.worktree-toolbar-filters .au-select-button { max-width: 100%; }
.worktree-scroll { flex: 1; min-height: 0; }
.worktree-projects {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 330px), 1fr));
  gap: 14px;
  padding: 2px 6px 8px 0;
}
.worktree-project { min-width: 0; display: grid; }
.worktree-project.linked { grid-column: 1 / -1; }
.worktree-project.expanded {
  --link-width: clamp(52px, 7cqi, 116px);
  grid-template-columns: minmax(0, 1fr) minmax(0, 2.2fr);
  align-items: center;
}
.worktree-node {
  min-width: 0;
  display: grid;
  align-content: start;
  gap: 5px;
  padding: 12px 14px;
  border: 1px solid var(--au-line);
  border-radius: 12px;
  background: var(--au-surface);
  overflow-wrap: anywhere;
}
.linked .worktree-root { background: color-mix(in srgb, var(--au-accent) 4%, var(--au-surface)); border-color: var(--au-accent-border); }
.worktree-copy { grid-template-columns: minmax(0, 1fr) auto; }
.worktree-copy > :not(.worktree-prune) { grid-column: 1; }
.worktree-prune { grid-column: 2; grid-row: 1 / span 3; align-self: center; }
.worktree-prune .au-button:disabled { opacity: .55; pointer-events: none; }
.worktree-title-line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; font-size: 14px; }
.worktree-title-line strong { flex: 1; min-width: 0; }
.worktree-title-line svg { width: 15px; height: 15px; color: var(--au-text-secondary); }
.linked .worktree-root .worktree-title-line:first-child > svg, .worktree-copy .worktree-title-line > svg { color: var(--au-accent); }
.worktree-title-line code { font: 550 13px var(--au-font-mono); }
.worktree-title-line .worktree-commit, .worktree-path { font: 12px/1.4 var(--au-font-mono); color: var(--au-text-secondary); }
.worktree-pill { padding: 1px 7px; border-radius: 999px; font-size: 12px; background: var(--au-surface-muted); color: var(--au-text-secondary); }
.worktree-pill.ok { background: color-mix(in srgb, var(--au-success) 14%, transparent); color: var(--au-success); }
.worktree-pill.warn { background: color-mix(in srgb, var(--au-warning) 14%, transparent); color: var(--au-warning); }
.worktree-toggle.au-button { padding: 0 6px; min-height: 26px; height: auto; gap: 4px; color: var(--au-accent-text); background: var(--au-accent-subtle); }
.worktree-session.au-button { min-width: 0; max-width: 100%; justify-self: start; margin-left: -6px; padding: 3px 6px; height: auto; white-space: normal; text-align: left; }
.worktree-session.au-button:is(:hover, :focus-visible) { color: var(--au-accent-text); }
.worktree-session svg { width: 14px; height: 14px; }
@container (max-width: 760px) {
  .worktree-project.expanded { --stacked: 1; --link-width: 38px; --branch-inset: 5px; grid-template-columns: minmax(0, 1fr); }
}
@container (max-width: 480px) {
  .worktree-project.expanded { --link-width: 26px; }
  .worktree-toolbar, .worktree-toolbar-filters { gap: 7px; }
  .worktree-refresh.au-button { padding-inline: 4px; min-width: 30px; }
  .worktree-refresh span { display: none; }
  .worktree-copy { grid-template-columns: minmax(0, 1fr); }
  .worktree-prune { grid-column: 1; grid-row: auto; justify-self: end; }
}
</style>
