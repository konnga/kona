<script setup lang="ts">
import { t } from '../i18n'
import ActionButton from './ActionButton.vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { BAlertDialog, BButton, BCheckbox, BSheet, BSpinner, BTextArea } from '@buddy-ui/vue'
import { ChevronLeft, ChevronRight, ChevronsUpDown, ListMinus, ListPlus, RotateCcw } from '@lucide/vue'
import ChangeWorkspaceLayout from './ChangeWorkspaceLayout.vue'
import type { ChangeScope } from '../change-workspace'
import { conversationWorkspacePath } from '../conversation-workspace'
import type { WorkspaceContext } from '../../../shared/workspace'
import type { GitChangeLine, GitFile, GitHunk, GitSide, GitState } from '../../../shared/git'
import GitConflictPanel from './GitConflictPanel.vue'
import GitOperationPanel from './GitOperationPanel.vue'
import FileEntryIcon from './FileEntryIcon.vue'
import EmptyStateIllustration from './EmptyStateIllustration.vue'
import WorkspaceReviewDiff from './WorkspaceReviewDiff.vue'
import type { GitOperationAction, GitOperationResult } from '../../../shared/git-operations'
import { conflictDrafts, dirtyConflictDraft, workspaceDirtyFiles } from '../file-drafts'
import { splitSourceLines } from '../diff-highlight'
import { parseUnifiedDiff } from '../diff-review'
import { gitFileStatus, gitGroupStats } from '../git-changes'
const props = defineProps<{ session: WorkspaceContext | null; sessions: WorkspaceContext[]; open: boolean; scope: GitSide | 'conflict'; turnAvailable: boolean }>()
const treeOpen = defineModel<boolean>('treeOpen', { required: true })
const emit = defineEmits<{ scope: [value: ChangeScope]; workspaceChanged: [root: string]; history: []; openFile: [path: string]; reviewFile: [path: string] }>()
const state = ref<GitState | null>(null), selected = ref<{ path: string; side: GitSide | 'conflict' } | null>(null)
const patch = ref(''), truncated = ref(false), error = ref(''), notice = ref(''), stale = ref(false)
const hunks = ref<GitHunk[]>([]), hunkUnavailable = ref<string | null>(null)
const lines = ref<GitChangeLine[]>([]), chosen = ref(new Set<string>())
const lineRows = computed(() => new Map(lines.value.map(line => [line.patchLine, line.id])))
const selectedRows = computed(() => new Set([...lineRows.value].filter(([, id]) => chosen.value.has(id)).map(([row]) => row)))
let anchor: number | null = null, lineShift = false
const loading = ref(false), reading = ref(false), writing = ref(false), previewRevision = ref('')
const messages = ref<Record<string, string>>({})
const commitOpen = ref(false), commitField = ref<InstanceType<typeof BTextArea>>(), restoreOpen = ref(false), restoreRevision = ref('')
function focusCommitInput(event: Event) {
  event.preventDefault()
  commitField.value?.focus()
}
function onCommitKeydown(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !disabled.value && staged.value.length && message.value.trim()) {
    event.preventDefault()
    void mutate('commit')
  }
}
const message = computed({ get: () => messages.value[props.session?.id ?? ''] ?? '', set: value => { if (props.session) messages.value[props.session.id] = value } })
const staged = computed(() => state.value?.files.filter(file => !file.conflict && file.index !== ' ') ?? [])
const unstaged = computed(() => state.value?.files.filter(file => !file.conflict && file.worktree !== ' ') ?? [])
const conflicts = computed(() => {
  const files = state.value?.files.filter(file => file.conflict) ?? []
  for (const draft of conflictDrafts.values()) if (draft.sessionId === props.session?.id && dirtyConflictDraft(draft) && !files.some(file => file.path === draft.path)) files.push({ path: draft.path, index: 'U', worktree: 'U', untracked: false, conflict: true, submodule: false })
  return files
})
const conflictBusy = ref(false), conflictRefresh = ref(0)
const operationOpen = ref(false), operationAction = ref<GitOperationAction>('continue'), operationBusy = ref(false)
const operationDisabled = computed(() => loading.value || reading.value || writing.value || conflictBusy.value || operationBusy.value || active.value || !!props.session?.archived)
function beginOperation(action: GitOperationAction) { if (operationDisabled.value) return; operationAction.value = action; operationOpen.value = true }
async function operationFinished(result: GitOperationResult) { emit('workspaceChanged', result.root); notice.value = result.message; await refresh() }
async function conflictChanged(root: string) { emit('workspaceChanged', root); notice.value = t('冲突结果已更新。'); await refresh() }
const files = computed(() => props.scope === 'conflict' ? conflicts.value : props.scope === 'staged' ? staged.value : unstaged.value)
const treeFiles = computed(() => files.value.map(file => ({ path: file.path, status: gitFileStatus(file, props.scope), stats: props.scope === 'conflict' ? undefined : file.stats?.[props.scope] })))
const totals = computed(() => gitGroupStats(files.value, props.scope))
const fileIndex = computed(() => files.value.findIndex(file => file.path === selected.value?.path))
const rows = computed(() => parseUnifiedDiff(patch.value))
const hunkRows = computed(() => new Map(hunks.value.map((hunk, index) => [hunk.headerLine, { ...hunk, number: index + 1 }])))
const active = computed(() => !!props.session && ['starting', 'running', 'awaiting', 'stopping'].includes(props.session.state))
const disabled = computed(() => loading.value || reading.value || writing.value || conflictBusy.value || operationBusy.value || stale.value || active.value || !!state.value?.blocked || !!props.session?.archived)
const selectedFile = computed(() => state.value?.files.find(file => file.path === selected.value?.path))
const selectedStats = computed(() => props.scope === 'conflict' ? undefined : selectedFile.value?.stats?.[props.scope])
const canStage = computed(() => !disabled.value && !!selected.value && !selectedFile.value?.submodule && previewRevision.value === state.value?.revision)
const canStageAll = computed(() => !disabled.value && props.scope !== 'conflict' && !!files.value.length && !files.value.some(file => file.submodule))
const dirty = computed(() => !!state.value && !!workspaceDirtyFiles(state.value.root, props.sessions).length)
const canRestore = computed(() => canStageAll.value && props.scope === 'unstaged' && !!state.value?.head && !dirty.value)
let generation = 0, previewGeneration = 0, checking = false, timer: ReturnType<typeof setInterval> | undefined
function api() { if (!window.desktop) throw new Error(t('请在桌面应用中操作 Git。')); return window.desktop }
function failure(value: unknown) { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('Git 操作失败。') }
function editorPath(path: string) {
  return state.value && props.session ? conversationWorkspacePath(`${state.value.root}/${path}`, props.session.cwd) : null
}
function openFile(path: string, review = false) {
  const file = editorPath(path)
  if (file) {
    if (review) emit('reviewFile', file)
    else emit('openFile', file)
  }
}
function adjacent(step: number) {
  const file = files.value[fileIndex.value + step]
  if (file) void select(file.path, props.scope)
}
function askRestore() {
  if (!canRestore.value || !state.value) return
  restoreRevision.value = state.value.revision
  restoreOpen.value = true
}
function confirmRestore() {
  if (canRestore.value && restoreRevision.value === state.value?.revision) void mutate('restore')
  restoreRevision.value = ''
}
function clearLines() { chosen.value = new Set(); anchor = null; lineShift = false }
function chooseLine(at: number, checked: boolean) {
  if (!canStage.value) return
  const next = new Set(chosen.value), start = lineShift && anchor !== null ? Math.min(anchor, at) : at, end = lineShift && anchor !== null ? Math.max(anchor, at) : at
  for (const line of lines.value) if (line.patchLine >= start && line.patchLine <= end) { if (checked) next.add(line.id); else next.delete(line.id) }
  lineShift = false
  if (next.size > 2000) { error.value = t('每次最多选择 2000 个改动行，请缩小范围。'); return }
  chosen.value = next; anchor = at
}
async function select(path: string, side: GitSide | 'conflict') {
  const id = props.session?.id, revision = state.value?.revision, seq = ++previewGeneration
  if (!id || !revision || writing.value || conflictBusy.value || operationBusy.value) return
  selected.value = { path, side }; patch.value = ''; hunks.value = []; lines.value = []; clearLines(); hunkUnavailable.value = null; previewRevision.value = ''; reading.value = true; error.value = ''
  if (side === 'conflict') { conflictRefresh.value++; reading.value = false; return }
  try { const result = await api().gitPreview(id, path, side, revision); if (seq !== previewGeneration) return; patch.value = result.patch; hunks.value = result.hunks ?? []; lines.value = result.lines ?? []; hunkUnavailable.value = result.hunkUnavailable ?? null; truncated.value = result.truncated; previewRevision.value = result.revision }
  catch (value) { if (seq === previewGeneration) { error.value = failure(value); stale.value = true } }
  finally { if (seq === previewGeneration) reading.value = false }
}
async function refresh() {
  const id = props.session?.id, seq = ++generation
  if (!id || writing.value) return
  previewGeneration++; loading.value = true; reading.value = false; error.value = ''; previewRevision.value = ''; patch.value = ''; lines.value = []; clearLines()
  try {
    const next = await api().gitState(id); if (seq !== generation) return
    state.value = next; stale.value = false
    const target = selected.value?.path
    const file = files.value.find(file => file.path === target) ?? files.value[0]
    if (file) await select(file.path, props.scope)
    else { selected.value = null; patch.value = ''; hunks.value = []; hunkUnavailable.value = null }
  } catch (value) { if (seq === generation) { error.value = failure(value); stale.value = true } }
  finally { if (seq === generation) loading.value = false }
}
async function check() {
  if (!props.open || !props.session || document.hidden || !state.value?.isGit || loading.value || writing.value || conflictBusy.value || operationBusy.value || checking || stale.value) return
  checking = true; const seq = generation, id = props.session.id
  try { const value = await api().gitState(id); if (seq === generation && props.open) { if (value.revision !== state.value?.revision) stale.value = true; else if (state.value) state.value.blocked = value.blocked } }
  catch { if (seq === generation && props.open) stale.value = true }
  finally { checking = false }
}
async function mutate(kind: 'stage' | 'commit' | 'hunk' | 'lines' | 'all' | 'restore', hunkId?: string) {
  const id = props.session?.id, revision = state.value?.revision, target = selected.value, seq = generation
  if (!id || !revision || disabled.value) return
  writing.value = true; error.value = ''; notice.value = ''
  try {
    if (kind === 'commit') {
      const result = await api().gitCommit(id, message.value, revision)
      if (seq !== generation) return
      message.value = ''; commitOpen.value = false; notice.value = `${result.message} ${result.oid.slice(0, 12)}`
    } else if (kind === 'all' && props.scope !== 'conflict') {
      const side = props.scope
      await api().gitStageAll(id, side, revision)
      if (seq === generation) notice.value = side === 'staged' ? t('已取消暂存。') : t('已暂存全部变更。')
    } else if (kind === 'restore') {
      const root = state.value?.root
      const saved = await api().gitRestoreUnstaged(id, revision)
      if (root) emit('workspaceChanged', root)
      if (seq === generation) notice.value = t('已还原未暂存变更。恢复副本保存在 stash {0}。', { 0: saved.slice(0, 12) })
    } else {
      if (!target || target.side === 'conflict' || previewRevision.value !== revision) return
      if (kind === 'lines') {
        if (!chosen.value.size) return
        await api().gitApplyLines(id, target.path, target.side, revision, [...chosen.value])
      } else if (kind === 'hunk') {
        if (!hunkId || !hunks.value.some(hunk => hunk.id === hunkId)) return
        await api().gitApplyHunk(id, target.path, target.side, revision, hunkId)
      } else if (target.side === 'unstaged') await api().gitStage(id, target.path, revision)
      else await api().gitUnstage(id, target.path, revision)
      if (seq !== generation) return
    }
  } catch (value) { if (seq === generation) { error.value = failure(value); stale.value = true } }
  finally { if (seq === generation) { writing.value = false; if (!error.value) await refresh() } }
}
watch([() => props.open, () => props.session?.id], () => {
  if (!operationBusy.value) operationOpen.value = false
  commitOpen.value = false; restoreOpen.value = false
  generation++; previewGeneration++; loading.value = false; reading.value = false; writing.value = false
  state.value = null; selected.value = null; patch.value = ''; error.value = ''; notice.value = ''; stale.value = false
  hunks.value = []; lines.value = []; clearLines(); hunkUnavailable.value = null
  if (props.open) void refresh()
}, { immediate: true })
watch(() => props.scope, () => { if (props.open) void refresh() })
async function loadWorkingContext(): Promise<string[] | null> {
  const id = props.session?.id, current = selected.value
  if (!id || !current || current.side !== 'unstaged' || !window.desktop) return null
  const file = selectedFile.value
  if (file && gitFileStatus(file, props.scope) === 'D') return null
  const target = editorPath(current.path)
  if (!target) return null
  const preview = await window.desktop.readWorkspaceFile(id, target)
  return preview.kind === 'text' ? splitSourceLines(preview.text) : null
}
onMounted(() => { timer = setInterval(() => void check(), 4000); window.addEventListener('focus', check) })
onUnmounted(() => { generation++; previewGeneration++; if (timer) clearInterval(timer); window.removeEventListener('focus', check) })
</script>
<template>
  <ChangeWorkspaceLayout v-model:tree-open="treeOpen" :scope="scope" :selected="selected?.path ?? ''" :files="treeFiles"
    :disabled="writing || conflictBusy || operationBusy" :conflicts="!!conflicts.length" :turn-available="turnAvailable"
    :totals="state?.isGit && scope !== 'conflict' ? totals : undefined" :refresh-disabled="loading || writing || conflictBusy || operationBusy"
    @scope="emit('scope', $event)" @select="select($event, scope)" @open-file="openFile($event)" @refresh="refresh" @history="emit('history')">
    <template #menu="{ close }">
      <span v-if="state?.branch" class="change-menu-branch muted">{{ state.branch }}</span>
      <BButton variant="ghost" size="sm" :disabled="disabled || !state?.isGit" @click="close(); commitOpen = true">{{ t('提交…') }}</BButton>
    </template>
    <template v-if="scope !== 'conflict'" #tools>
      <ActionButton v-if="scope === 'unstaged'" variant="ghost" size="sm" icon-only :label="t('还原全部')" :disabled="!canRestore" @click="askRestore">
        <RotateCcw aria-hidden="true" />
      </ActionButton>
      <ActionButton variant="ghost" size="sm" icon-only :label="scope === 'staged' ? t('取消暂存全部') : t('暂存全部')" :disabled="!canStageAll" @click="mutate('all')">
        <ListMinus v-if="scope === 'staged'" aria-hidden="true" />
        <ListPlus v-else aria-hidden="true" />
      </ActionButton>
    </template>
    <template #status>
      <div v-if="error || notice || stale || state?.operation || state?.blocked || active" class="change-status">
        <p v-if="error" class="inspection-error" role="alert">{{ error }}</p>
        <p v-if="notice" role="status">{{ notice }}</p>
        <p v-if="stale">{{ t('文件或暂存区已变化，请刷新后继续。') }}</p>
        <div v-else-if="state?.operation" class="git-operation-actions">
          <strong>{{ t('正在') }}{{ state.operation }}</strong>
          <BButton size="sm" :disabled="operationDisabled" @click="beginOperation('continue')">{{ t('继续') }}{{ state.operation }}</BButton>
          <BButton size="sm" :disabled="operationDisabled" @click="beginOperation('abort')">{{ t('中止') }}{{ state.operation }}</BButton>
        </div>
        <p v-else-if="state?.blocked">{{ state.blocked }}</p>
        <p v-else-if="active">{{ t('Agent 运行中') }}</p>
      </div>
    </template>
    <BSpinner v-if="loading && !state" :label="t('读取 Git 状态')" />
    <p v-else-if="state && !state.isGit" class="change-empty">{{ t('当前工作目录不属于 Git 仓库。') }}</p>
    <template v-else-if="state?.isGit">
      <GitConflictPanel v-if="selected?.side === 'conflict' && session" :session="session" :sessions="sessions" :path="selected.path"
        :revision="state.revision" :refresh-token="conflictRefresh" :stale="stale"
        :disabled="loading || writing || operationBusy || active || session.archived" @busy="conflictBusy = $event" @changed="conflictChanged" />
      <section v-else-if="selected" class="change-git-preview" :aria-label="selected.path">
        <div class="change-sticky-header">
          <header class="change-diff-heading">
            <BButton :title="selected.path" :aria-label="t('打开文件 {0}', { 0: selected.path })" variant="ghost" size="sm" class="change-diff-name"
              :disabled="!editorPath(selected.path) || !!selectedFile && gitFileStatus(selectedFile, scope) === 'D'" @click="openFile(selected.path)">
              <FileEntryIcon :path="selected.path" /><span>{{ selected.path }}</span>
            </BButton>
            <span v-if="selectedStats?.binary" class="change-summary-count">{{ t('二进制') }}</span>
            <span v-else-if="selectedStats" class="change-amounts">
              <span v-if="selectedStats.additions" class="git-additions">+{{ selectedStats.additions }}</span>
              <span v-if="selectedStats.deletions" class="git-deletions">−{{ selectedStats.deletions }}</span>
            </span>
            <ActionButton variant="ghost" size="sm" icon-only :label="t('上一个变更文件')" :disabled="fileIndex <= 0 || writing" @click="adjacent(-1)"><ChevronLeft aria-hidden="true" /></ActionButton>
            <ActionButton variant="ghost" size="sm" icon-only :label="t('下一个变更文件')" :disabled="fileIndex < 0 || fileIndex >= files.length - 1 || writing" @click="adjacent(1)"><ChevronRight aria-hidden="true" /></ActionButton>
          </header>
          <div class="change-file-actions">
            <BButton size="sm" :disabled="!canStage" @click="mutate('stage')">{{ selected.side === 'staged' ? t('取消暂存文件') : t('暂存整个文件') }}</BButton>
            <BButton v-if="lines.length" size="sm" variant="ghost" :disabled="!canStage || !chosen.size" @click="mutate('lines')">
              {{ selected.side === 'staged' ? t('取消暂存所选行') : t('暂存所选行') }}（{{ chosen.size }}）
            </BButton>
            <BButton v-if="editorPath(selected.path)" size="sm" variant="ghost" @click="openFile(selected.path, true)">{{ t('批注') }}</BButton>
            <BButton v-if="chosen.size" size="sm" variant="ghost" :disabled="writing" @click="clearLines">{{ t('清除选择') }}</BButton>
          </div>
        </div>
        <BSpinner v-if="reading" :label="t('读取 Git 差异')" />
        <WorkspaceReviewDiff v-else-if="patch" :label="t('提交差异')" class="change-git-diff git-diff-scroll"
          :rows="rows" :file-path="selected.path" :selected-rows="selectedRows" :reviewable="false"
          :load-context="selected.side === 'unstaged' ? loadWorkingContext : undefined">
          <template #range="{ row, label, context, canExpand, loading: expanding, expand }">
            <div class="git-hunk">
              <button v-if="canExpand && expand" type="button" class="git-hunk-expand" :disabled="expanding"
                :aria-label="t('展开 {0}', { 0: label ?? row.text })" @click="expand(false)">
                <ChevronsUpDown class="git-hunk-expand-icon" aria-hidden="true" />
                <span class="git-hunk-label">{{ expanding ? t('正在加载…') : (label ?? row.text) }}</span>
                <code v-if="context">{{ context }}</code>
              </button>
              <span v-else class="git-hunk-summary">
                <span class="git-hunk-label">{{ label ?? row.text }}</span>
                <code v-if="context">{{ context }}</code>
              </span>
              <BButton v-if="hunkRows.has(row.index)" size="sm" :disabled="!canStage"
                :aria-label="t('{0}第 {1} 块', { 0: selected.side === 'staged' ? t('取消暂存') : t('暂存'), 1: hunkRows.get(row.index)!.number })"
                @click="mutate('hunk', hunkRows.get(row.index)!.id)">{{ selected.side === 'staged' ? t('取消暂存此块') : t('暂存此块') }}</BButton>
            </div>
          </template>
          <template v-if="lines.length" #lineTools="{ row }">
            <div class="git-line-choice">
              <BCheckbox v-if="lineRows.has(row.index)" size="sm" :model-value="chosen.has(lineRows.get(row.index)!)" :disabled="!canStage"
                :label="t('选择{0}行 {1}', { 0: row.kind === 'remove' ? t('删除') : t('新增'), 1: row.kind === 'remove' ? row.oldLine : row.newLine })"
                @click="lineShift = $event.shiftKey" @update:model-value="chooseLine(row.index, $event)" />
            </div>
          </template>
        </WorkspaceReviewDiff>
        <p v-if="patch && hunkUnavailable && !selectedFile?.submodule" class="change-empty">{{ truncated ? t('差异过长，已截断。') : hunkUnavailable }}</p>
      </section>
      <div v-else class="change-empty illustrated-empty-state">
        <EmptyStateIllustration scene="gitClean" />
        <p>{{ scope === 'unstaged' ? t('没有未暂存变更') : scope === 'staged' ? t('没有已暂存变更') : t('没有冲突文件') }}</p>
        <BButton v-if="scope !== 'conflict' && conflicts.length" variant="ghost" size="sm" @click="emit('scope', 'conflict')">{{ t('查看冲突') }}</BButton>
      </div>
    </template>
    <template v-if="scope !== 'conflict' && staged.length" #footer>
      <BButton variant="primary" size="sm" :disabled="disabled || !state?.isGit" @click="commitOpen = true">{{ t('提交（') }}{{ staged.length }}）</BButton>
    </template>
  </ChangeWorkspaceLayout>
  <BSheet v-model:open="commitOpen" :title="t('提交')" description="" class="git-commit-modal"
    :close-on-outside="!writing" @open-auto-focus="focusCommitInput" @keydown="onCommitKeydown">
    <div class="git-commit-body">
      <BTextArea ref="commitField" v-model="message" :label="t('提交信息')" :rows="4" :max-rows="10" :maxlength="10000" :disabled="writing" :placeholder="t('说明本次变更')" />
      <p v-if="error" class="inspection-error" role="alert">{{ error }}</p>
    </div>
    <template #footer>
      <BButton variant="ghost" size="sm" :disabled="writing" @click="commitOpen = false">{{ t('取消') }}</BButton>
      <BButton variant="primary" size="sm" :disabled="disabled || !staged.length || !message.trim()" @click="mutate('commit')">{{ writing ? t('正在处理…') : t('提交已暂存内容（{0}）', { 0: staged.length }) }}</BButton>
    </template>
  </BSheet>
  <BAlertDialog v-model:open="restoreOpen" :title="t('还原全部未暂存变更？')"
    :description="t('将还原 {0} 个文件的未暂存变更。改动会保存到 Git stash，已有暂存内容会保留。', { 0: files.length })"
    :confirm-label="t('还原全部')" :cancel-label="t('取消')" danger @confirm="confirmRestore" @cancel="restoreRevision = ''" />
  <GitOperationPanel v-if="session && state" v-model:open="operationOpen" :session="session" :sessions="sessions" :action="operationAction" :revision="state.revision" :disabled="loading || writing || conflictBusy || active || session.archived" @busy="operationBusy = $event" @finished="operationFinished" />
</template>

<style scoped>
.change-amounts { display: flex; gap: 5px; flex: none; font-size: 12px; font-variant-numeric: tabular-nums; }
.change-menu-branch { padding: 4px 8px 6px; margin-bottom: 2px; border-bottom: 1px solid var(--au-line); font-size: 12px; font-weight: 500; overflow-wrap: anywhere; }
.change-status { padding: 5px 10px; border-bottom: 1px solid var(--au-line); min-width: 0; }
.change-status p { margin: 4px 0; font-size: 12px; overflow-wrap: anywhere; }
.change-large-diff { margin: 8px; padding: 8px 10px; border: 1px solid var(--au-line); border-radius: var(--au-radius-small); color: var(--au-text-secondary); font-size: 12px; }
.change-sticky-header { position: sticky; top: 0; z-index: 4; background: var(--au-surface); }
.change-sticky-header .change-diff-heading { position: static; }
.change-file-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 3px; padding: 4px 6px; border-bottom: 1px solid var(--au-line); background: var(--au-surface); }
.change-file-actions :deep(.au-button) { min-height: 24px; padding: 2px 7px; font-size: 12px; white-space: nowrap; }
.change-git-preview { min-width: 0; }
.change-git-diff.git-diff-scroll { width: 100%; min-width: 0; height: auto; border: 0; border-radius: 0; }
.change-git-diff :deep(.diff-content) { padding: 0; }
.git-hunk-expand { flex: 1; min-width: 0; display: inline-flex; align-items: center; gap: 7px; padding: 2px 6px; margin-inline-start: -6px; border: 0; border-radius: var(--au-radius-small); background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; transition: background 120ms ease, color 120ms ease; }
.git-hunk-expand:hover:not(:disabled) { background: color-mix(in srgb, var(--au-accent) 8%, transparent); color: var(--au-accent-text, var(--au-accent)); }
.git-hunk-expand:disabled { cursor: wait; opacity: 0.7; }
.git-hunk-expand-icon { flex: none; width: 13px; height: 13px; color: var(--au-text-tertiary); }
.git-hunk-expand:hover:not(:disabled) .git-hunk-expand-icon { color: var(--au-accent-text, var(--au-accent)); }
.git-hunk-expand code { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--au-text-tertiary); font: 12px/1.4 var(--au-font-mono); }
.git-commit-body { display: grid; gap: 10px; min-width: 0; }
.git-commit-body > .inspection-error { margin: 0; font-size: 12.5px; }
</style>

<style>
.au-sheet.git-commit-modal[data-layout='desktop'][data-side='auto'] {
  width: min(440px, calc(100vw - 48px));
  height: auto;
  max-height: min(420px, calc(100dvh - 48px));
}
.git-commit-modal .au-sheet-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
