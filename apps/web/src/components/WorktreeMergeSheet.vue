<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import { computed, ref, watch } from 'vue'
import { BButton, BCheckbox, BScrollArea, BSegmentedControl, BSheet, BSpinner, BTextField } from '@buddy-ui/vue'
import { ArrowRight, CircleAlert, GitBranch, GitMerge } from '@lucide/vue'
import type { MergeWorktreeResult, WorktreeMergeMode, WorktreeMergePreview } from '@kona/shared/orchestration'
import { useAppToast } from '../toast'

const props = defineProps<{
  open: boolean
  workerId?: string | undefined
  sessionId?: string | undefined
  title?: string | undefined
}>()
const emit = defineEmits<{
  'update:open': [boolean]
  merged: [MergeWorktreeResult]
}>()
const toast = useAppToast()

const loading = ref(false)
const merging = ref(false)
const error = ref('')
const preview = ref<WorktreeMergePreview | null>(null)
const result = ref<MergeWorktreeResult | null>(null)
const mode = ref<WorktreeMergeMode>('merge')
const autoCommitDirty = ref(true)
const cleanupWorktree = ref(true)
const commitMessage = ref('')

const modeOptions = liveI18n(() => ([
  { value: 'merge', label: t('常规合并') },
  { value: 'squash', label: t('压缩为单次提交') },
]))

const targetPayload = computed(() =>
  props.workerId ? { workerId: props.workerId } : props.sessionId ? { sessionId: props.sessionId } : null,
)

const canSubmit = computed(() => {
  if (!preview.value || loading.value || merging.value) return false
  if (!preview.value.canMerge) return false
  if (preview.value.dirtyCount > 0 && !autoCommitDirty.value && preview.value.commitCount === 0) return false
  return true
})

async function loadPreview() {
  if (!props.open || !targetPayload.value || !window.desktop?.orchestrationPreviewWorktreeMerge) return
  loading.value = true
  error.value = ''
  result.value = null
  try {
    preview.value = await window.desktop.orchestrationPreviewWorktreeMerge(targetPayload.value)
  } catch (cause) {
    preview.value = null
    error.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : t('读取 Worktree 状态失败。')
  } finally {
    loading.value = false
  }
}

watch([() => props.open, () => props.workerId, () => props.sessionId], ([open]) => {
  if (open) {
    commitMessage.value = ''
    void loadPreview()
  }
}, { immediate: true })

async function submitMerge() {
  if (!canSubmit.value || !targetPayload.value || !window.desktop?.orchestrationMergeWorktree) return
  merging.value = true
  error.value = ''
  try {
    const res = await window.desktop.orchestrationMergeWorktree({
      ...targetPayload.value,
      mode: mode.value,
      autoCommitDirty: autoCommitDirty.value,
      cleanupWorktree: cleanupWorktree.value,
      ...(commitMessage.value.trim() ? { commitMessage: commitMessage.value.trim() } : {}),
    })
    result.value = res
    if (res.status === 'merged') {
      toast.notify({ title: res.message, tone: 'success', duration: 3500 })
      emit('merged', res)
      emit('update:open', false)
    } else if (res.status === 'conflicts') {
      toast.notify({ title: res.message, tone: 'info', duration: 5000 })
      emit('merged', res)
    } else {
      toast.notify({ title: res.message, duration: 3000 })
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : t('合并 Worktree 分支失败，请检查 Git 状态。')
  } finally {
    merging.value = false
  }
}

function close() {
  if (!merging.value) emit('update:open', false)
}

function statusBadge(status: string): string {
  if (status.startsWith('A') || status === '?') return 'A'
  if (status.startsWith('D')) return 'D'
  return 'M'
}
</script>

<template>
  <BSheet
    :open="open"
    :title="t('合并 Worktree')"
    description=""
    side="right"
    class="capability-manager worktree-merge-sheet"
    :close-on-outside="!merging"
    @update:open="!$event && close()"
  >
    <div class="wt-merge-body">
      <div v-if="title" class="wt-merge-subtitle">{{ title }}</div>

      <div v-if="loading" class="wt-merge-loading" role="status">
        <BSpinner size="sm" :label="t('正在检查 Worktree 改动…')" />
        <span>{{ t('正在检查 Worktree 改动…') }}</span>
      </div>

      <p v-else-if="error" role="alert" class="capability-error">{{ error }}</p>

      <template v-else-if="result && result.status === 'conflicts'">
        <div class="wt-merge-conflict" role="alert">
          <div class="wt-merge-conflict-head">
            <CircleAlert aria-hidden="true" />
            <strong>{{ t('合并存在冲突') }}</strong>
          </div>
          <p>{{ result.message }}</p>
          <ul v-if="result.conflictFiles?.length" class="wt-merge-conflict-list">
            <li v-for="file in result.conflictFiles" :key="file"><code>{{ file }}</code></li>
          </ul>
        </div>
      </template>

      <template v-else-if="preview">
        <div class="wt-merge-route">
          <span class="wt-branch-pill">
            <GitBranch aria-hidden="true" />
            <code>{{ preview.sourceBranch || 'HEAD' }}</code>
          </span>
          <ArrowRight class="wt-route-arrow" aria-hidden="true" />
          <span class="wt-branch-pill is-target">
            <GitBranch aria-hidden="true" />
            <code>{{ preview.targetBranch }}</code>
          </span>
        </div>

        <div class="wt-merge-stats">
          <span>{{ t('{0} 个提交', { 0: preview.commitCount }) }}</span>
          <span v-if="preview.dirtyCount > 0">{{ t('{0} 处未提交改动', { 0: preview.dirtyCount }) }}</span>
          <span>{{ t('{0} 个涉及文件', { 0: preview.files.length }) }}</span>
        </div>

        <p v-if="!preview.canMerge && preview.reason" role="alert" class="wt-merge-notice">
          {{ preview.reason }}
        </p>

        <div v-if="preview.files.length" class="wt-merge-files-wrap">
          <span class="wt-merge-label">{{ t('涉及改动文件') }}</span>
          <BScrollArea class="wt-merge-files-scroll" :label="t('涉及改动文件')">
            <ul class="wt-merge-files">
              <li v-for="file in preview.files" :key="file.path">
                <span class="wt-file-status" :data-kind="statusBadge(file.status)">{{ statusBadge(file.status) }}</span>
                <code :title="file.path">{{ file.path }}</code>
              </li>
            </ul>
          </BScrollArea>
        </div>

        <template v-if="preview.canMerge">
          <div class="wt-merge-field">
            <span class="wt-merge-label">{{ t('合并方式') }}</span>
            <BSegmentedControl v-model="mode" :label="t('合并方式')" :options="modeOptions" :disabled="merging" />
          </div>

          <BTextField
            v-model="commitMessage"
            :label="t('提交说明（可选）')"
            :placeholder="t('留空将自动生成合并提交说明')"
            :maxlength="240"
            :disabled="merging"
          />

          <div class="wt-merge-checks">
            <BCheckbox
              v-if="preview.dirtyCount > 0"
              v-model="autoCommitDirty"
              size="sm"
              :label="t('合并前自动提交 Worktree 中的未提交改动')"
              :disabled="merging"
            />
            <BCheckbox
              v-model="cleanupWorktree"
              size="sm"
              :label="t('合并后自动清理 Worktree 目录与分支')"
              :disabled="merging"
            />
          </div>
        </template>
      </template>
    </div>

    <template #footer>
      <template v-if="result && result.status === 'conflicts'">
        <BButton variant="primary" size="sm" @click="close">{{ t('前往处理冲突') }}</BButton>
      </template>
      <template v-else>
        <BButton variant="ghost" size="sm" :disabled="merging" @click="close">{{ t('取消') }}</BButton>
        <BButton
          variant="primary"
          size="sm"
          :loading="merging"
          :disabled="!canSubmit"
          @click="submitMerge"
        >
          <GitMerge v-if="!merging" aria-hidden="true" />
          {{ merging ? t('正在合并…') : t('一键合并') }}
        </BButton>
      </template>
    </template>
  </BSheet>
</template>

<style scoped>
.wt-merge-body {
  display: grid;
  gap: 14px;
  min-width: 0;
}
.wt-merge-subtitle {
  font-size: 13px;
  font-weight: 550;
  color: var(--au-text);
  overflow-wrap: anywhere;
}
.wt-merge-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px 8px;
  color: var(--au-text-secondary);
  font-size: 13px;
}
.wt-merge-route {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-control);
  background: var(--au-bg);
}
.wt-branch-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--au-surface-muted);
  color: var(--au-text);
  font-size: 12px;
  max-width: 100%;
}
.wt-branch-pill.is-target {
  background: var(--au-selection-surface);
  color: var(--au-accent-text, var(--au-accent));
}
.wt-branch-pill svg,
.wt-route-arrow {
  width: 13px;
  height: 13px;
  flex: none;
}
.wt-route-arrow {
  color: var(--au-text-tertiary);
}
.wt-branch-pill code {
  font: 12px var(--au-font-mono);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wt-merge-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  font-size: 12px;
  color: var(--au-text-secondary);
  font-variant-numeric: tabular-nums;
}
.wt-merge-notice {
  margin: 0;
  padding: 9px 12px;
  border: 1px solid color-mix(in srgb, var(--au-warning) 35%, var(--au-line));
  border-radius: var(--au-radius-control);
  background: color-mix(in srgb, var(--au-warning) 8%, var(--au-surface));
  color: var(--au-text);
  font-size: 12.5px;
  line-height: 1.5;
}
.wt-merge-conflict {
  display: grid;
  gap: 8px;
  padding: 12px;
  border: 1px solid color-mix(in srgb, var(--au-danger) 35%, var(--au-line));
  border-radius: var(--au-radius-control);
  background: color-mix(in srgb, var(--au-danger) 7%, var(--au-surface));
  font-size: 13px;
}
.wt-merge-conflict-head {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--au-danger);
}
.wt-merge-conflict-head svg {
  width: 15px;
  height: 15px;
}
.wt-merge-conflict p {
  margin: 0;
  line-height: 1.5;
}
.wt-merge-conflict-list {
  margin: 0;
  padding-inline-start: 18px;
  display: grid;
  gap: 4px;
  font: 12px var(--au-font-mono);
}
.wt-merge-files-wrap,
.wt-merge-field {
  display: grid;
  gap: 6px;
  min-width: 0;
}
.wt-merge-label {
  font-size: 12px;
  color: var(--au-text-secondary);
}
.wt-merge-files-scroll {
  max-height: 200px;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-control);
  background: var(--au-surface);
}
.wt-merge-files {
  list-style: none;
  margin: 0;
  padding: 4px 0;
}
.wt-merge-files li {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  font-size: 12px;
}
.wt-merge-files li + li {
  border-top: 1px solid color-mix(in srgb, var(--au-line) 55%, transparent);
}
.wt-merge-files code {
  flex: 1;
  min-width: 0;
  font: 12px var(--au-font-mono);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wt-file-status {
  flex: none;
  width: 16px;
  text-align: center;
  font: 600 11px var(--au-font-mono);
  color: var(--au-text-secondary);
}
.wt-file-status[data-kind='A'] { color: var(--au-success, var(--au-accent)); }
.wt-file-status[data-kind='D'] { color: var(--au-danger); }
.wt-file-status[data-kind='M'] { color: var(--au-warning); }
.wt-merge-checks {
  display: grid;
  gap: 4px;
}
</style>
