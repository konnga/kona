<script setup lang="ts">
import { t } from '../i18n'
import { computed, onMounted, reactive, ref } from 'vue'
import { FolderGit2, RefreshCw, Trash2 } from '@lucide/vue'
import { BAlert, BButton, BCheckbox, BScrollArea, BSelectButton } from '@buddy-ui/vue'
import type { Snapshot } from '@kona/shared/protocol'
import type { WorktreeRecord } from '@kona/shared/platform-governance'
import { useAppToast } from '../toast'

const props = defineProps<{ snapshot: Snapshot; available: boolean }>()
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

const filtered = computed(() =>
  records.value.filter(item => {
    if (projectFilter.value !== 'all' && item.projectId !== projectFilter.value) return false
    if (onlyCleanable.value) return canPrune(item)
    return true
  }),
)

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
      <BButton size="sm" variant="ghost" :disabled="loading" @click="refresh"><RefreshCw aria-hidden="true" />{{ t('刷新') }}</BButton>
    </div>

    <BAlert v-if="error" tone="danger" :title="error" closable :close-label="t('关闭')" @close="error = ''" />

    <BScrollArea :label="t('Worktree 列表')" class="worktree-scroll">
      <p v-if="!loading && !filtered.length" class="muted">{{ t('没有符合条件的 Worktree。') }}</p>
      <div v-else class="settings-card">
        <div v-for="item in filtered" :key="item.path" class="settings-row worktree-row">
          <div class="worktree-copy">
            <div class="worktree-title-line">
              <FolderGit2 aria-hidden="true" />
              <strong>{{ item.projectName }}</strong>
              <code class="worktree-branch">{{ item.branch }}</code>
              <span class="muted">{{ item.commit }}</span>
              <span v-if="item.isMain" class="worktree-pill">{{ t('主目录') }}</span>
              <span v-else-if="item.prunable" class="worktree-pill warn">{{ t('已失效') }}</span>
              <span v-else-if="item.dirty" class="worktree-pill warn">{{ item.dirtyCount }} {{ t('处未提交') }}</span>
              <span v-else class="worktree-pill ok">{{ t('干净') }}</span>
              <span v-if="!item.isMain && item.hasActiveTerminal" class="worktree-pill warn">{{ t('活动终端') }}</span>
              <span v-if="item.sessionArchived" class="worktree-pill">{{ t('关联会话已归档') }}</span>
              <span v-else-if="!item.isMain && !item.sessionId" class="worktree-pill">{{ t('孤立副本') }}</span>
            </div>
            <span class="worktree-path">{{ item.path }}</span>
            <span v-if="item.sessionTitle" class="muted">{{ t('关联会话：') }}{{ item.sessionTitle }}</span>
          </div>
          <div class="worktree-actions">
            <BButton v-if="item.sessionId" size="sm" variant="ghost" @click="emit('openSession', item.sessionId)">{{ t('打开会话') }}</BButton>
            <BButton
              v-if="!item.isMain"
              size="sm"
              variant="ghost"
              :aria-description="pruneBlockReason(item) || undefined"
              :disabled="!available || !canPrune(item) || busy.has(item.path)"
              @click="prune(item)"
            >
              <Trash2 aria-hidden="true" />{{ busy.has(item.path) ? t('清理中…') : t('清理') }}
            </BButton>
          </div>
        </div>
      </div>
    </BScrollArea>
  </div>
</template>

<style scoped>
.worktree-panel { display: flex; flex-direction: column; gap: 14px; flex: 1; min-height: 0; }
.worktree-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
.worktree-toolbar-filters { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.worktree-scroll { flex: 1; min-height: 0; }
.worktree-row { align-items: center; }
.worktree-copy { display: grid; gap: 4px; min-width: 0; flex: 1; }
.worktree-title-line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 13px; }
.worktree-title-line svg { width: 14px; height: 14px; color: var(--au-text-secondary); }
.worktree-branch { padding: 1px 6px; border-radius: 5px; background: var(--au-surface-muted); font: 12px var(--au-font-mono); }
.worktree-path { font: 12px var(--au-font-mono); color: var(--au-text-secondary); overflow-wrap: anywhere; }
.worktree-pill { padding: 1px 7px; border-radius: 999px; font-size: 12px; background: var(--au-surface-muted); color: var(--au-text-secondary); }
.worktree-pill.ok { background: color-mix(in srgb, var(--au-success) 14%, transparent); color: var(--au-success); }
.worktree-pill.warn { background: color-mix(in srgb, var(--au-warning) 14%, transparent); color: var(--au-warning); }
.worktree-actions { display: flex; align-items: center; gap: 4px; flex: none; }
</style>
