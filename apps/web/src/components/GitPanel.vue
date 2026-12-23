<script setup lang="ts">
import { t } from '../i18n'
import ActionButton from './ActionButton.vue'
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue'
import { BAlertDialog, BButton, BCheckbox, BSheet, BTextArea } from '@buddy-ui/vue'
import { ArrowUpRight, ChevronLeft, ChevronRight, ChevronsUpDown, GitCommitHorizontal, ListMinus, ListPlus, Minus, Plus, RotateCcw, Undo2 } from '@lucide/vue'
import ChangeDiffSkeleton from './ChangeDiffSkeleton.vue'
import ChangeWorkspaceLayout from './ChangeWorkspaceLayout.vue'
import { changeDiffDisplay, type ChangeFileGroup, type ChangeScope } from '../change-workspace'
import { conversationWorkspacePath } from '../conversation-workspace'
import type { WorkspaceContext } from '@kona/shared/workspace'
import type { GitChangeLine, GitFile, GitHunk, GitSide, GitState } from '@kona/shared/git'
import GitConflictPanel from './GitConflictPanel.vue'
import GitOperationPanel from './GitOperationPanel.vue'
import FileEntryIcon from './FileEntryIcon.vue'
import EmptyStateIllustration from './EmptyStateIllustration.vue'
import WorkspaceReviewDiff from './WorkspaceReviewDiff.vue'
import type EditableSplitDiffComponent from '@kona/editor/EditableSplitDiff.vue'
import type { SplitDiffHunk, SplitDiffLineChoice } from '@kona/editor/EditableSplitDiff.vue'
import type { GitOperationAction, GitOperationResult } from '@kona/shared/git-operations'
import { conflictDrafts, dirtyConflictDraft, discardDraft, draftKey, fileDrafts, fileDraftsFull, openDraft, workspaceDirtyFiles, type TextFile } from '../file-drafts'
import { splitSourceLines } from '@kona/editor/diff-highlight'
import { parseUnifiedDiff } from '../diff-review'
import { gitFileStatus, gitGroupStats } from '../git-changes'
import { useAppMessage } from '../message'
import { workbenchPreferences } from '../workbench-preferences'
const EditableSplitDiff = defineAsyncComponent(() => import('@kona/editor/EditableSplitDiff.vue'))
const appMessage = useAppMessage()
const props = defineProps<{ session: WorkspaceContext | null; sessions: WorkspaceContext[]; open: boolean; scope: 'working' | 'conflict'; turnAvailable: boolean }>()
const treeOpen = defineModel<boolean>('treeOpen', { required: true })
const emit = defineEmits<{ scope: [value: ChangeScope]; workspaceChanged: [root: string]; history: []; openFile: [path: string]; reviewFile: [path: string] }>()
const state = ref<GitState | null>(null), selected = ref<{ path: string; side: GitSide | 'conflict' } | null>(null)
const patch = ref(''), truncated = ref(false), error = ref(''), notice = ref(''), stale = ref(false)
const originalText = ref<string | null>(null), workingFile = ref<TextFile | null>(null)
const splitEditor = ref<InstanceType<typeof EditableSplitDiffComponent>>()
const hunks = ref<GitHunk[]>([])
const lines = ref<GitChangeLine[]>([]), chosen = ref(new Set<string>())
const lineRows = computed(() => new Map(lines.value.map(line => [line.patchLine, line.id])))
const selectedRows = computed(() => new Set([...lineRows.value].filter(([, id]) => chosen.value.has(id)).map(([row]) => row)))
let anchor: number | null = null, lineShift = false
const loading = ref(false), reading = ref(false), writing = ref(false), previewRevision = ref('')
const messages = ref<Record<string, string>>({})
const commitOpen = ref(false), commitField = ref<InstanceType<typeof BTextArea>>(), restoreOpen = ref(false), restoreRevision = ref('')
const discardOpen = ref(false), discardTarget = ref<{ path: string; untracked: boolean; revision: string } | null>(null)
function focusCommitInput(event: Event) {
  event.preventDefault()
  commitField.value?.focus()
}
const message = computed({ get: () => messages.value[props.session?.id ?? ''] ?? '', set: value => { if (props.session) messages.value[props.session.id] = value } })
const staged = computed(() => state.value?.files.filter(file => !file.conflict && file.index !== ' ') ?? [])
const unstaged = computed(() => state.value?.files.filter(file => !file.conflict && file.worktree !== ' ') ?? [])
const workingFiles = computed(() => state.value?.files.filter(file => !file.conflict) ?? [])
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
const entries = computed<{ path: string; side: GitSide | 'conflict'; file: GitFile }[]>(() =>
  props.scope === 'conflict'
    ? conflicts.value.map(file => ({ path: file.path, side: 'conflict' as const, file }))
    : [
      ...staged.value.map(file => ({ path: file.path, side: 'staged' as const, file })),
      ...unstaged.value.map(file => ({ path: file.path, side: 'unstaged' as const, file })),
    ],
)
const treeFiles = computed(() =>
  props.scope === 'conflict'
    ? conflicts.value.map(file => ({ path: file.path, status: gitFileStatus(file, 'conflict'), stats: undefined }))
    : workingFiles.value.map(file => ({ path: file.path, status: gitFileStatus(file), stats: undefined })),
)
const treeGroups = computed<ChangeFileGroup[] | undefined>(() => {
  if (props.scope === 'conflict') return undefined
  const groups: ChangeFileGroup[] = []
  if (staged.value.length) groups.push({
    id: 'staged',
    label: t('已暂存'),
    files: staged.value.map(file => ({ path: file.path, status: gitFileStatus(file, 'staged'), stats: file.stats?.staged })),
  })
  if (unstaged.value.length) groups.push({
    id: 'unstaged',
    label: t('未暂存'),
    files: unstaged.value.map(file => ({ path: file.path, status: gitFileStatus(file, 'unstaged'), stats: file.stats?.unstaged })),
  })
  return groups
})
const selectedKey = computed(() => !selected.value ? '' : props.scope === 'conflict' ? selected.value.path : `${selected.value.side}:${selected.value.path}`)
const totals = computed(() => {
  if (props.scope === 'conflict') return { additions: 0, deletions: 0 }
  const s = gitGroupStats(staged.value, 'staged'), u = gitGroupStats(unstaged.value, 'unstaged')
  return { additions: s.additions + u.additions, deletions: s.deletions + u.deletions }
})
const fileIndex = computed(() => selected.value ? entries.value.findIndex(entry => entry.path === selected.value!.path && entry.side === selected.value!.side) : -1)
const rows = computed(() => parseUnifiedDiff(patch.value))
const hunkRows = computed(() => new Map(hunks.value.map((hunk, index) => [hunk.headerLine, { ...hunk, number: index + 1 }])))
const active = computed(() => !!props.session && ['starting', 'running', 'awaiting', 'stopping'].includes(props.session.state))
const disabled = computed(() => loading.value || reading.value || writing.value || conflictBusy.value || operationBusy.value || stale.value || active.value || !!state.value?.blocked || !!props.session?.archived)
const selectedFile = computed(() => selected.value ? entries.value.find(entry => entry.path === selected.value!.path && entry.side === selected.value!.side)?.file ?? state.value?.files.find(file => file.path === selected.value!.path) : undefined)
const selectedStats = computed(() => !selected.value || selected.value.side === 'conflict' ? undefined : selectedFile.value?.stats?.[selected.value.side])
const selectedEditorPath = computed(() => selected.value ? editorPath(selected.value.path) : null)
const selectedDraft = computed(() => props.session && selectedEditorPath.value ? fileDrafts.get(draftKey(props.session.id, selectedEditorPath.value)) : undefined)
const selectedWorkingBase = computed<TextFile | null>(() => selectedDraft.value?.base ?? workingFile.value)
const selectedDraftText = computed(() => selectedDraft.value?.text ?? workingFile.value?.text ?? '')
const selectedDraftDirty = computed(() => !!selectedDraft.value && selectedDraft.value.text !== selectedDraft.value.base.text)
const selectedDraftSaving = computed(() => !!selectedDraft.value?.saving)
const splitEditable = computed(() =>
  changeDiffDisplay.split
  && selected.value?.side === 'unstaged'
  && originalText.value !== null
  && !!selectedWorkingBase.value
  && !!selectedWorkingBase.value.saveRevision
  && !selectedFile.value?.submodule
  && !(selectedFile.value && gitFileStatus(selectedFile.value, 'unstaged') === 'D'),
)
const splitCanEdit = computed(() =>
  splitEditable.value
  && !active.value
  && !props.session?.archived
  && !writing.value
  && !conflictBusy.value
  && !operationBusy.value
  && !selectedDraft.value?.disk
  && (!!selectedDraft.value || !fileDraftsFull.value),
)
const HUNK_HEADER_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/
const splitHunks = computed<SplitDiffHunk[]>(() => {
  if (!hunks.value.length) return []
  const diffRows = rows.value
  const hideCtx = changeDiffDisplay.hideContext
  return hunks.value.map((hunk, index) => {
    const header = diffRows[hunk.headerLine]?.text ?? ''
    const match = HUNK_HEADER_RE.exec(header)
    const oldStart = match ? Number(match[1]) : 1
    const oldCount = match ? (match[2] === undefined ? 1 : Number(match[2])) : 1
    const newStart = match ? Number(match[3]) : 1
    const newCount = match ? (match[4] === undefined ? 1 : Number(match[4])) : 1
    const context = (match?.[5] ?? '').trim()
    let changeOld: number | null = null
    let changeNew: number | null = null
    for (let i = hunk.headerLine + 1; i < hunk.endLine && i < diffRows.length; i++) {
      const row = diffRows[i]
      if (!row) continue
      if (changeOld === null && row.kind === 'remove' && row.oldLine !== null) changeOld = row.oldLine
      if (changeNew === null && row.kind === 'add' && row.newLine !== null) changeNew = row.newLine
      if (changeOld !== null && changeNew !== null) break
    }
    const defaultOld = oldCount === 0 ? oldStart + 1 : Math.max(1, oldStart)
    const defaultNew = newCount === 0 ? newStart + 1 : Math.max(1, newStart)
    return {
      id: hunk.id,
      number: index + 1,
      oldLine: hideCtx ? (changeOld ?? defaultOld) : defaultOld,
      newLine: hideCtx ? (changeNew ?? defaultNew) : defaultNew,
      label: header,
      context,
    }
  })
})
const splitLineChoices = computed(() => {
  const oldMap = new Map<number, SplitDiffLineChoice>()
  const newMap = new Map<number, SplitDiffLineChoice>()
  if (!lines.value.length) return { oldMap, newMap }
  const map = lineRows.value
  for (const row of rows.value) {
    const id = map.get(row.index)
    if (!id) continue
    if (row.kind === 'remove' && row.oldLine !== null) oldMap.set(row.oldLine, { id, patchLine: row.index })
    else if (row.kind === 'add' && row.newLine !== null) newMap.set(row.newLine, { id, patchLine: row.index })
  }
  return { oldMap, newMap }
})
const canStage = computed(() => !disabled.value && !selectedDraftDirty.value && !selectedDraftSaving.value && !!selected.value && selected.value.side !== 'conflict' && !selectedFile.value?.submodule && previewRevision.value === state.value?.revision)
const canStageAllUnstaged = computed(() => !disabled.value && props.scope === 'working' && !!unstaged.value.length && !unstaged.value.some(file => file.submodule))
const canUnstageAll = computed(() => !disabled.value && props.scope === 'working' && !!staged.value.length && !staged.value.some(file => file.submodule))
const dirtyPathSet = computed(() => {
  if (!state.value) return new Set<string>()
  const paths = new Set<string>()
  for (const draft of workspaceDirtyFiles(state.value.root, props.sessions)) paths.add(draft.path)
  return paths
})
const dirty = computed(() => dirtyPathSet.value.size > 0)
const filesByPath = computed(() => new Map((state.value?.files ?? []).map(file => [file.path, file])))
const canRestore = computed(() => canStageAllUnstaged.value && !!state.value?.head && !dirty.value)
function fileDirty(path: string) {
  if (!state.value || !dirtyPathSet.value.size) return false
  if (dirtyPathSet.value.has(path)) return true
  const target = editorPath(path)
  return !!target && dirtyPathSet.value.has(target)
}
function canStageFile(path: string) {
  return !disabled.value && !filesByPath.value.get(path)?.submodule
}
function canDiscardFile(path: string) {
  const file = filesByPath.value.get(path)
  return !disabled.value && !!file && !file.conflict && !file.submodule && file.worktree !== ' ' && !fileDirty(path)
}
function askDiscardFile(path: string) {
  const file = state.value?.files.find(item => item.path === path)
  if (!canDiscardFile(path) || !state.value || !file) return
  discardTarget.value = { path: file.path, untracked: file.untracked, revision: state.value.revision }
  discardOpen.value = true
}
function confirmDiscardFile() {
  const target = discardTarget.value
  discardTarget.value = null
  if (target && canDiscardFile(target.path) && target.revision === state.value?.revision) {
    void mutate('discard', undefined, undefined, target.path, target.untracked)
  }
}
let generation = 0, previewGeneration = 0, workingReadGeneration = 0, checking = false, timer: ReturnType<typeof setInterval> | undefined
let autoSaveTimer: ReturnType<typeof setTimeout> | undefined
const activeSaves = new Map<string, Promise<boolean>>()
let lastSession: WorkspaceContext | null = null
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
function clearAutoSave() {
  if (autoSaveTimer !== undefined) { clearTimeout(autoSaveTimer); autoSaveTimer = undefined }
}
function canSaveEditDraft(session: WorkspaceContext | null | undefined, targetPath: string | null | undefined, allowConflict = false) {
  if (!session || !targetPath || session.archived || ['starting', 'running', 'awaiting', 'stopping'].includes(session.state)) return false
  const draft = fileDrafts.get(draftKey(session.id, targetPath))
  if (!draft || draft.saving || !draft.base.saveRevision || draft.text === draft.base.text) return false
  if (!allowConflict && draft.disk) return false
  return true
}
function scheduleAutoSave() {
  clearAutoSave()
  if (workbenchPreferences.editorAutoSave !== 'delay') return
  const session = props.session, targetPath = selectedEditorPath.value, gitPath = selected.value?.path
  if (!session || !targetPath || !gitPath || selectedDraft.value?.disk) return
  autoSaveTimer = setTimeout(() => {
    autoSaveTimer = undefined
    if (workbenchPreferences.editorAutoSave === 'delay' && canSaveEditDraft(props.session, selectedEditorPath.value) && selected.value?.path === gitPath) {
      void saveEditDraft(props.session!, selectedEditorPath.value!, gitPath, { silent: true })
    }
  }, 1000)
}
function flushCurrentAutoSave(
  session: WorkspaceContext | null | undefined = props.session,
  targetPath: string | null | undefined = selectedEditorPath.value,
  gitPath: string | null | undefined = selected.value?.path,
): Promise<boolean> {
  clearAutoSave()
  if (session?.id === props.session?.id && targetPath === selectedEditorPath.value) splitEditor.value?.flush()
  const inFlight = session && targetPath ? activeSaves.get(draftKey(session.id, targetPath)) : undefined
  if (inFlight) return inFlight
  if (workbenchPreferences.editorAutoSave !== 'delay') return Promise.resolve(false)
  if (gitPath && canSaveEditDraft(session, targetPath)) return saveEditDraft(session!, targetPath!, gitPath, { silent: true })
  return Promise.resolve(false)
}
function onWindowBlur() {
  if (props.open) flushCurrentAutoSave()
}
async function loadWorkingFile(path: string, previewSeq: number) {
  const id = props.session?.id
  const target = editorPath(path)
  if (!id || !target || !window.desktop) { workingFile.value = null; return }
  const readSeq = ++workingReadGeneration
  try {
    const preview = await window.desktop.readWorkspaceFile(id, target)
    if (readSeq !== workingReadGeneration || previewSeq !== previewGeneration || props.session?.id !== id) return
    const draft = fileDrafts.get(draftKey(id, target))
    if (draft && draft.text !== draft.base.text) {
      if (preview.kind !== 'text' || preview.saveRevision !== draft.base.saveRevision) {
        draft.disk = preview
        draft.error = t('未保存草稿已保留，下方显示重新读取的磁盘版本。')
      }
      workingFile.value = draft.base
      return
    }
    if (draft) discardDraft(id, target)
    workingFile.value = preview.kind === 'text' && preview.saveRevision ? preview : null
  } catch {
    if (readSeq === workingReadGeneration && previewSeq === previewGeneration) workingFile.value = null
  }
}
function onSplitEditChange(text: string) {
  const base = selectedWorkingBase.value
  if (!props.session || !base || !splitCanEdit.value) return
  const draft = selectedDraft.value ?? openDraft(props.session.id, base)
  if (draft.text === text) return
  draft.text = text
  clearLines()
  if (!draft.saving && !draft.disk) scheduleAutoSave()
}
async function syncGitAfterSave(sessionId: string, gitPath: string) {
  if (props.session?.id !== sessionId || writing.value || conflictBusy.value || operationBusy.value) return
  const seq = generation
  try {
    const next = await api().gitState(sessionId)
    if (seq !== generation || props.session?.id !== sessionId) return
    state.value = next
    stale.value = false
    if (selected.value?.path === gitPath && selected.value.side === 'unstaged') {
      const stillUnstaged = next.files.some(file => !file.conflict && file.worktree !== ' ' && file.path === gitPath)
      if (!stillUnstaged) {
        patch.value = ''; hunks.value = []; lines.value = []; truncated.value = false; previewRevision.value = ''; clearLines()
        return
      }
      const pSeq = previewGeneration
      const result = await api().gitPreview(sessionId, gitPath, 'unstaged', next.revision)
      if (seq !== generation || pSeq !== previewGeneration || selected.value?.path !== gitPath) return
      patch.value = result.patch
      hunks.value = result.hunks ?? []
      lines.value = result.lines ?? []
      truncated.value = result.truncated
      previewRevision.value = result.revision
      originalText.value = result.originalText ?? originalText.value
      clearLines()
    }
  } catch {
    if (seq === generation) stale.value = true
  }
}
function saveEditDraft(session: WorkspaceContext, targetPath: string, gitPath: string, options?: { silent?: boolean }): Promise<boolean> {
  const silent = Boolean(options?.silent)
  const id = session.id, key = draftKey(id, targetPath)
  if (id === props.session?.id && targetPath === selectedEditorPath.value) {
    clearAutoSave()
    splitEditor.value?.flush()
  }
  if (!canSaveEditDraft(session, targetPath, !silent)) return Promise.resolve(false)
  const draft = fileDrafts.get(key)!
  draft.saving = true; draft.error = ''
  const rawText = draft.text
  const editorFocused = id === props.session?.id && targetPath === selectedEditorPath.value && Boolean(splitEditor.value?.hasFocus())
  const sent = (!silent || !editorFocused) && workbenchPreferences.editorInsertFinalNewline && rawText.length > 0 && !rawText.endsWith('\n')
    ? rawText + (rawText.includes('\r\n') ? '\r\n' : '\n')
    : rawText
  if (sent !== draft.text) draft.text = sent
  const task = (async () => {
    try {
      const saved = await api().saveWorkspaceFile(id, draft.path, draft.base.saveRevision!, sent)
      if (saved.kind !== 'text') throw new Error(t('保存结果无法读取为文本，请核对文件。'))
      draft.base = saved; draft.disk = null
      if (props.session?.id === id && selectedEditorPath.value === draft.path) {
        workingFile.value = saved
        if (!silent) appMessage.success(t('文件已保存。'), { id: 'git-panel:save', duration: 2400 })
      }
      if (state.value?.root) emit('workspaceChanged', state.value.root)
      await syncGitAfterSave(id, gitPath)
      return true
    } catch (value) {
      draft.error = failure(value)
      try {
        const disk = await api().readWorkspaceFile(id, draft.path)
        if (disk.kind !== 'text' || disk.saveRevision !== draft.base.saveRevision) draft.disk = disk
      } catch {}
      return false
    } finally {
      activeSaves.delete(key)
      draft.saving = false
      if (draft.text !== draft.base.text && !draft.disk && workbenchPreferences.editorAutoSave === 'delay'
        && props.session?.id === id && selectedEditorPath.value === draft.path) {
        scheduleAutoSave()
      }
    }
  })()
  activeSaves.set(key, task)
  return task
}
function saveActiveEdit(silent = false) {
  if (props.session && selectedEditorPath.value && selected.value?.path) {
    void saveEditDraft(props.session, selectedEditorPath.value, selected.value.path, { silent })
  }
}
function rebaseEditDraft() {
  const draft = selectedDraft.value
  if (draft?.disk?.kind === 'text' && draft.disk.saveRevision && !draft.saving) {
    draft.base = draft.disk
    workingFile.value = draft.disk
    draft.disk = null; draft.error = ''
    if (workbenchPreferences.editorAutoSave === 'delay') scheduleAutoSave()
    appMessage.info(t('保存基准已更新，请核对草稿后保存。'), { id: 'git-panel:notice', duration: 3200 })
  }
}
function adoptDiskEditVersion() {
  const draft = selectedDraft.value
  if (!props.session || !draft || draft.saving) return
  const replacement = draft.disk?.kind === 'text' && draft.disk.saveRevision ? draft.disk : null
  discardDraft(props.session.id, draft.path)
  workingFile.value = replacement
  void refresh()
}
function onSplitChooseLine(patchLine: number, checked: boolean, shiftKey: boolean) {
  lineShift = shiftKey
  chooseLine(patchLine, checked)
}
function adjacent(step: number) {
  const entry = entries.value[fileIndex.value + step]
  if (entry) void select(entry.path, entry.side)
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
  const id = props.session?.id, revision = state.value?.revision
  if (!id || !revision || writing.value || conflictBusy.value || operationBusy.value) return
  if (selected.value && (selected.value.path !== path || selected.value.side !== side)) flushCurrentAutoSave()
  const seq = ++previewGeneration
  workingReadGeneration++
  selected.value = { path, side }; patch.value = ''; originalText.value = null; workingFile.value = null; hunks.value = []; lines.value = []; clearLines(); previewRevision.value = ''; reading.value = true; error.value = ''
  if (side === 'conflict') { conflictRefresh.value++; reading.value = false; return }
  try {
    const result = await api().gitPreview(id, path, side, revision)
    if (seq !== previewGeneration) return
    patch.value = result.patch; hunks.value = result.hunks ?? []; lines.value = result.lines ?? []; truncated.value = result.truncated; previewRevision.value = result.revision
    originalText.value = side === 'unstaged' ? (result.originalText ?? null) : null
    if (side === 'unstaged' && changeDiffDisplay.split && originalText.value !== null) {
      await loadWorkingFile(path, seq)
    }
  }
  catch (value) { if (seq === previewGeneration) { error.value = failure(value); stale.value = true } }
  finally { if (seq === previewGeneration) reading.value = false }
}
async function refresh() {
  const id = props.session?.id, seq = ++generation
  if (!id || writing.value) return
  await flushCurrentAutoSave()
  if (seq !== generation || props.session?.id !== id) return
  previewGeneration++; workingReadGeneration++; loading.value = true; reading.value = false; error.value = ''; previewRevision.value = ''; patch.value = ''; originalText.value = null; workingFile.value = null; lines.value = []; clearLines()
  try {
    const next = await api().gitState(id); if (seq !== generation) return
    state.value = next; stale.value = false
    const current = selected.value
    const nextEntry = current
      ? (entries.value.find(entry => entry.path === current.path && entry.side === current.side)
        ?? (current.side !== 'conflict' ? entries.value.find(entry => entry.path === current.path && entry.side !== current.side) : undefined)
        ?? entries.value.find(entry => entry.side === current.side)
        ?? entries.value[0])
      : entries.value[0]
    if (nextEntry) await select(nextEntry.path, nextEntry.side)
    else { selected.value = null; patch.value = ''; originalText.value = null; workingFile.value = null; hunks.value = [] }
  } catch (value) { if (seq === generation) { error.value = failure(value); stale.value = true } }
  finally { if (seq === generation) loading.value = false }
}
async function check() {
  if (!props.open || !props.session || document.hidden || !state.value?.isGit || loading.value || writing.value || conflictBusy.value || operationBusy.value || checking || stale.value || selectedDraftSaving.value || activeSaves.size > 0) return
  checking = true; const seq = generation, id = props.session.id
  try { const value = await api().gitState(id); if (seq === generation && props.open) { if (value.revision !== state.value?.revision) stale.value = true; else if (state.value) state.value.blocked = value.blocked } }
  catch { if (seq === generation && props.open) stale.value = true }
  finally { checking = false }
}
async function mutate(kind: 'stage' | 'commit' | 'hunk' | 'lines' | 'all' | 'restore' | 'file' | 'discard', hunkId?: string, sideArg?: GitSide, pathArg?: string, untrackedArg?: boolean) {
  const id = props.session?.id, revision = state.value?.revision, target = selected.value, seq = generation
  if (!id || !revision || disabled.value) return
  writing.value = true; error.value = ''; notice.value = ''
  try {
    if (kind === 'commit') {
      const result = await api().gitCommit(id, message.value, revision)
      if (seq !== generation) return
      message.value = ''; commitOpen.value = false; notice.value = `${result.message} ${result.oid.slice(0, 12)}`
    } else if (kind === 'all' && sideArg) {
      await api().gitStageAll(id, sideArg, revision)
      if (seq === generation) notice.value = sideArg === 'staged' ? t('已取消暂存。') : t('已暂存全部变更。')
    } else if (kind === 'file' && sideArg && pathArg) {
      if (sideArg === 'unstaged') await api().gitStage(id, pathArg, revision)
      else await api().gitUnstage(id, pathArg, revision)
      if (seq !== generation) return
    } else if (kind === 'discard' && pathArg) {
      const root = state.value?.root
      await api().gitRestoreFile(id, pathArg, revision)
      if (root) emit('workspaceChanged', root)
      if (seq === generation) notice.value = untrackedArg ? t('已删除未跟踪文件 {0}。', { 0: pathArg }) : t('已放弃 {0} 的更改。', { 0: pathArg })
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
watch([() => props.open, () => props.session?.id], (_next, prev) => {
  const oldId = prev?.[1]
  if (lastSession && (oldId === lastSession.id || !props.open)) {
    flushCurrentAutoSave(lastSession, selectedEditorPath.value, selected.value?.path)
  } else {
    clearAutoSave()
  }
  lastSession = props.session
  if (!operationBusy.value) operationOpen.value = false
  commitOpen.value = false; restoreOpen.value = false; discardOpen.value = false; discardTarget.value = null
  generation++; previewGeneration++; workingReadGeneration++; loading.value = false; reading.value = false; writing.value = false
  state.value = null; selected.value = null; patch.value = ''; originalText.value = null; workingFile.value = null; error.value = ''; notice.value = ''; stale.value = false
  hunks.value = []; lines.value = []; clearLines()
  if (props.open) void refresh()
}, { immediate: true })
watch(() => props.scope, () => { if (props.open) void refresh() })
watch(() => changeDiffDisplay.split, split => {
  if (!split) {
    flushCurrentAutoSave()
    return
  }
  if (selected.value?.side === 'unstaged' && originalText.value !== null && !workingFile.value && !reading.value) {
    void loadWorkingFile(selected.value.path, previewGeneration)
  }
})
watch(() => props.session?.state, () => {
  lastSession = props.session
  if (!active.value && workbenchPreferences.editorAutoSave === 'delay' && canSaveEditDraft(props.session, selectedEditorPath.value)) {
    scheduleAutoSave()
  }
})
watch(() => workbenchPreferences.editorAutoSave, mode => {
  if (mode === 'delay') {
    if (canSaveEditDraft(props.session, selectedEditorPath.value) && selected.value?.path) {
      void saveEditDraft(props.session!, selectedEditorPath.value!, selected.value.path, { silent: true })
    }
  } else {
    clearAutoSave()
  }
})
async function loadWorkingContext(): Promise<string[] | null> {
  const id = props.session?.id, current = selected.value
  if (!id || !current || current.side !== 'unstaged' || !window.desktop) return null
  const file = selectedFile.value
  if (file && gitFileStatus(file, current.side) === 'D') return null
  const target = editorPath(current.path)
  if (!target) return null
  const preview = await window.desktop.readWorkspaceFile(id, target)
  return preview.kind === 'text' ? splitSourceLines(preview.text) : null
}
onMounted(() => { timer = setInterval(() => void check(), 4000); window.addEventListener('focus', check); window.addEventListener('blur', onWindowBlur) })
onUnmounted(() => { flushCurrentAutoSave(); generation++; previewGeneration++; workingReadGeneration++; if (timer) clearInterval(timer); window.removeEventListener('focus', check); window.removeEventListener('blur', onWindowBlur) })
</script>
<template>
  <ChangeWorkspaceLayout v-model:tree-open="treeOpen" :scope="scope" :selected="selectedKey" :files="treeFiles" :groups="treeGroups"
    :disabled="writing || conflictBusy || operationBusy" :loading="loading && !state" :conflicts="!!conflicts.length" :turn-available="turnAvailable"
    :totals="state?.isGit && scope !== 'conflict' ? totals : undefined" :refresh-disabled="loading || writing || conflictBusy || operationBusy"
    @scope="emit('scope', $event)" @select="(path, group) => select(path, group === 'staged' || group === 'unstaged' ? group : 'conflict')" @open-file="openFile($event)" @refresh="refresh">
    <template #primary>
      <BButton variant="ghost" size="sm" class="change-commit-button" :disabled="disabled || !state?.isGit" @click="commitOpen = true">
        <GitCommitHorizontal aria-hidden="true" />
        <span>{{ t('提交') }}</span>
      </BButton>
    </template>
    <template v-if="scope === 'working'" #tools>
      <ActionButton variant="ghost" size="sm" icon-only :label="t('还原全部')" :disabled="!canRestore" @click="askRestore">
        <RotateCcw aria-hidden="true" />
      </ActionButton>
      <ActionButton variant="ghost" size="sm" icon-only :label="t('暂存全部')" :disabled="!canStageAllUnstaged" @click="mutate('all', undefined, 'unstaged')">
        <ListPlus aria-hidden="true" />
      </ActionButton>
      <ActionButton v-if="staged.length" variant="ghost" size="sm" icon-only :label="t('取消暂存全部')" :disabled="!canUnstageAll" @click="mutate('all', undefined, 'staged')">
        <ListMinus aria-hidden="true" />
      </ActionButton>
    </template>
    <template v-if="scope === 'working'" #groupActions="{ group }">
      <template v-if="group.id === 'staged'">
        <ActionButton variant="ghost" size="sm" icon-only :label="t('取消暂存全部')" :disabled="!canUnstageAll" @click="mutate('all', undefined, 'staged')">
          <Minus aria-hidden="true" />
        </ActionButton>
      </template>
      <template v-else-if="group.id === 'unstaged'">
        <ActionButton variant="ghost" size="sm" icon-only :label="t('还原全部')" :disabled="!canRestore" @click="askRestore">
          <RotateCcw aria-hidden="true" />
        </ActionButton>
        <ActionButton variant="ghost" size="sm" icon-only :label="t('暂存全部')" :disabled="!canStageAllUnstaged" @click="mutate('all', undefined, 'unstaged')">
          <Plus aria-hidden="true" />
        </ActionButton>
      </template>
    </template>
    <template v-if="scope === 'working'" #fileActions="{ file, groupId }">
      <ActionButton variant="ghost" size="sm" icon-only :label="t('打开文件 {0}', { 0: file.path })" :hint="t('打开文件')"
        :disabled="!editorPath(file.path) || file.status === 'D'" @click="openFile(file.path)">
        <ArrowUpRight aria-hidden="true" />
      </ActionButton>
      <template v-if="groupId === 'staged'">
        <ActionButton variant="ghost" size="sm" icon-only :label="t('取消暂存文件')" :disabled="!canStageFile(file.path)" @click="mutate('file', undefined, 'staged', file.path)">
          <Minus aria-hidden="true" />
        </ActionButton>
      </template>
      <template v-else-if="groupId === 'unstaged'">
        <ActionButton variant="ghost" size="sm" icon-only class="change-discard-action" :label="t('放弃更改')" :disabled="!canDiscardFile(file.path)" @click="askDiscardFile(file.path)">
          <Undo2 aria-hidden="true" />
        </ActionButton>
        <ActionButton variant="ghost" size="sm" icon-only :label="t('暂存文件')" :disabled="!canStageFile(file.path)" @click="mutate('file', undefined, 'unstaged', file.path)">
          <Plus aria-hidden="true" />
        </ActionButton>
      </template>
    </template>
    <template #status>
      <div v-if="error || selectedDraft?.error || notice || stale || state?.operation || state?.blocked || active" class="change-status">
        <p v-if="error" class="inspection-error" role="alert">{{ error }}</p>
        <p v-if="selectedDraft?.error" class="inspection-error" role="alert">{{ selectedDraft.error }}</p>
        <div v-if="selectedDraft?.disk" class="git-operation-actions">
          <BButton size="sm" :disabled="selectedDraft.disk.kind !== 'text' || !selectedDraft.disk.saveRevision || selectedDraft.saving" @click="rebaseEditDraft">{{ t('已合并，更新基准') }}</BButton>
          <BButton size="sm" variant="ghost" :disabled="selectedDraft.saving" @click="adoptDiskEditVersion">{{ t('采用磁盘版本') }}</BButton>
        </div>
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
    <ChangeDiffSkeleton v-if="loading && !state" variant="panel" :label="t('读取 Git 状态')" />
    <p v-else-if="state && !state.isGit" class="change-empty">{{ t('当前工作目录不属于 Git 仓库。') }}</p>
    <template v-else-if="state?.isGit">
      <GitConflictPanel v-if="selected?.side === 'conflict' && session" :session="session" :sessions="sessions" :path="selected.path"
        :revision="state.revision" :refresh-token="conflictRefresh" :stale="stale"
        :disabled="loading || writing || operationBusy || active || session.archived" @busy="conflictBusy = $event" @changed="conflictChanged" />
      <section v-else-if="selected" class="change-git-preview" :aria-label="selected.path">
        <div class="change-sticky-header">
          <header class="change-diff-heading">
            <BButton :title="selected.path" :aria-label="t('打开文件 {0}', { 0: selected.path })" variant="ghost" size="sm" class="change-diff-name"
              :disabled="!editorPath(selected.path) || !!selectedFile && gitFileStatus(selectedFile, selected.side) === 'D'" @click="openFile(selected.path)">
              <FileEntryIcon :path="selected.path" /><span>{{ selected.path }}</span><span v-if="selectedDraftDirty" class="file-dirty-dot" :aria-label="t('未保存')">●</span>
            </BButton>
            <span class="change-side-badge" :data-side="selected.side">{{ selected.side === 'staged' ? t('已暂存') : t('未暂存') }}</span>
            <span v-if="selectedStats?.binary" class="change-summary-count">{{ t('二进制') }}</span>
            <span v-else-if="selectedStats" class="change-amounts">
              <span v-if="selectedStats.additions" class="git-additions">+{{ selectedStats.additions }}</span>
              <span v-if="selectedStats.deletions" class="git-deletions">−{{ selectedStats.deletions }}</span>
            </span>
            <ActionButton variant="ghost" size="sm" icon-only :label="t('上一个变更文件')" :disabled="fileIndex <= 0 || writing" @click="adjacent(-1)"><ChevronLeft aria-hidden="true" /></ActionButton>
            <ActionButton variant="ghost" size="sm" icon-only :label="t('下一个变更文件')" :disabled="fileIndex < 0 || fileIndex >= entries.length - 1 || writing" @click="adjacent(1)"><ChevronRight aria-hidden="true" /></ActionButton>
          </header>
          <div class="change-file-actions">
            <BButton size="sm" :disabled="!canStage" @click="mutate('stage')">{{ selected.side === 'staged' ? t('取消暂存文件') : t('暂存整个文件') }}</BButton>
            <BButton v-if="lines.length" size="sm" variant="ghost" :disabled="!canStage || !chosen.size" @click="mutate('lines')">
              {{ selected.side === 'staged' ? t('取消暂存所选行') : t('暂存所选行') }}（{{ chosen.size }}）
            </BButton>
            <BButton v-if="splitEditable && selectedDraftDirty && workbenchPreferences.editorAutoSave !== 'delay'" size="sm" variant="ghost" :disabled="selectedDraftSaving || !splitCanEdit" @click="saveActiveEdit(false)">{{ t('保存') }}</BButton>
            <BButton v-if="selected.side === 'unstaged'" size="sm" variant="ghost" class="change-discard-btn" :disabled="!canDiscardFile(selected.path)" @click="askDiscardFile(selected.path)">{{ t('放弃更改') }}</BButton>
            <BButton v-if="editorPath(selected.path)" size="sm" variant="ghost" @click="openFile(selected.path, true)">{{ t('批注') }}</BButton>
            <BButton v-if="chosen.size" size="sm" variant="ghost" :disabled="writing" @click="clearLines">{{ t('清除选择') }}</BButton>
          </div>
        </div>
        <ChangeDiffSkeleton v-if="reading" variant="diff" :label="t('读取 Git 差异')" />
        <EditableSplitDiff v-else-if="splitEditable" :key="`${session?.id}:${selected.path}`" ref="splitEditor"
          class="change-git-diff" :label="t('提交差异')" :original-text="originalText!" :text="selectedDraftText" :path="selected.path"
          :editable="splitCanEdit" :disabled="writing" :tab-size="workbenchPreferences.editorTabSize"
          :wrap="changeDiffDisplay.wrap" :hide-context="changeDiffDisplay.hideContext"
          :hunks="splitHunks" :old-line-choices="splitLineChoices.oldMap" :new-line-choices="splitLineChoices.newMap"
          :selected-line-ids="chosen" :stage-disabled="!canStage"
          @change="onSplitEditChange" @save="saveActiveEdit(false)" @blur="flushCurrentAutoSave()"
          @stage-hunk="mutate('hunk', $event)" @choose-line="onSplitChooseLine" />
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
        <p v-if="!splitEditable && patch && truncated" class="change-empty">{{ t('差异过长，已截断。') }}</p>
      </section>
      <div v-else class="change-empty illustrated-empty-state">
        <EmptyStateIllustration scene="gitClean" />
        <p>{{ scope === 'working' ? t('没有更改') : t('没有冲突文件') }}</p>
        <BButton v-if="scope !== 'conflict' && conflicts.length" variant="ghost" size="sm" @click="emit('scope', 'conflict')">{{ t('查看冲突') }}</BButton>
      </div>
    </template>
    <template v-if="scope !== 'conflict' && staged.length" #footer>
      <BButton variant="primary" size="sm" :disabled="disabled || !state?.isGit" @click="commitOpen = true">{{ t('提交（') }}{{ staged.length }}）</BButton>
    </template>
  </ChangeWorkspaceLayout>
  <BSheet v-model:open="commitOpen" :title="t('提交')" description="" class="git-commit-modal"
    :close-on-outside="!writing" submit-on-enter="enter" @open-auto-focus="focusCommitInput">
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
    :description="t('将还原 {0} 个文件的未暂存变更。改动会保存到 Git stash，已有暂存内容会保留。', { 0: unstaged.length })"
    :confirm-label="t('还原全部')" :cancel-label="t('取消')" danger @confirm="confirmRestore" @cancel="restoreRevision = ''" />
  <BAlertDialog v-model:open="discardOpen" :title="discardTarget?.untracked ? t('删除未跟踪文件？') : t('放弃文件更改？')"
    :description="discardTarget?.untracked ? t('将永久删除未跟踪文件 {0}，此操作无法撤销。', { 0: discardTarget?.path ?? '' }) : t('将放弃 {0} 的未暂存更改，已有暂存内容会保留。此操作无法撤销。', { 0: discardTarget?.path ?? '' })"
    :confirm-label="discardTarget?.untracked ? t('删除文件') : t('放弃更改')" :cancel-label="t('取消')" danger @confirm="confirmDiscardFile" @cancel="discardTarget = null" />
  <GitOperationPanel v-if="session && state" v-model:open="operationOpen" :session="session" :sessions="sessions" :action="operationAction" :revision="state.revision" :disabled="loading || writing || conflictBusy || active || session.archived" @busy="operationBusy = $event" @finished="operationFinished" />
</template>

<style scoped>
.change-amounts { display: flex; gap: 5px; flex: none; font-size: 12px; font-variant-numeric: tabular-nums; }
.change-side-badge { flex: none; padding: 1px 6px; border-radius: 999px; background: var(--au-surface-muted); color: var(--au-text-secondary); font-size: 11px; font-weight: 500; line-height: 16px; white-space: nowrap; }
.change-side-badge[data-side='staged'] { background: color-mix(in srgb, var(--au-success-text) 12%, transparent); color: var(--au-success-text); }
.change-status { padding: 5px 10px; border-bottom: 1px solid var(--au-line); min-width: 0; }
.change-status p { margin: 4px 0; font-size: 12px; overflow-wrap: anywhere; }
.change-large-diff { margin: 8px; padding: 8px 10px; border: 1px solid var(--au-line); border-radius: var(--au-radius-small); color: var(--au-text-secondary); font-size: 12px; }
.change-sticky-header { position: sticky; top: 0; z-index: 4; background: var(--au-surface); }
.change-sticky-header .change-diff-heading { position: static; }
.change-file-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 3px; padding: 4px 6px; border-bottom: 1px solid var(--au-line); background: var(--au-surface); }
.change-file-actions :deep(.au-button) { min-height: 24px; padding: 2px 7px; font-size: 12px; white-space: nowrap; }
.change-discard-btn:hover:not(:disabled), :deep(.change-discard-action:hover:not(:disabled)) { color: var(--au-danger); }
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
