<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { BButton, BCheckbox, BDisclosureGroup, BScrollArea, BSheet, BSpinner, BTextArea } from '@buddy-ui/vue'
import PanelFrame from './PanelFrame.vue'
import type { Session } from '../../../shared/protocol'
import type { GitChangeLine, GitFile, GitHunk, GitSide, GitState } from '../../../shared/git'
import GitConflictPanel from './GitConflictPanel.vue'
import GitOperationPanel from './GitOperationPanel.vue'
import type { GitOperationAction, GitOperationResult } from '../../../shared/git-operations'
import { conflictDrafts, dirtyConflictDraft } from '../file-drafts'
import { parseUnifiedDiff } from '../diff-review'
const props = defineProps<{ session: Session | null; sessions: Session[]; open: boolean; embedded?: boolean }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; workspaceChanged: [root: string] }>()
const state = ref<GitState | null>(null), selected = ref<{ path: string; side: GitSide | 'conflict' } | null>(null)
const patch = ref(''), truncated = ref(false), error = ref(''), notice = ref(''), stale = ref(false)
const hunks = ref<GitHunk[]>([]), hunkUnavailable = ref<string | null>(null)
const lines = ref<GitChangeLine[]>([]), chosen = ref(new Set<string>())
const lineRows = computed(() => new Map(lines.value.map(line => [line.patchLine, line.id])))
let anchor: number | null = null, lineShift = false
const loading = ref(false), reading = ref(false), writing = ref(false), previewRevision = ref('')
const messages = ref<Record<string, string>>({})
const collapsed = ref<Record<string, boolean>>({})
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
async function conflictChanged(root: string) { emit('workspaceChanged', root); notice.value = '冲突结果已更新。'; await refresh() }
const groups = computed(() => [...(conflicts.value.length ? [{ side: 'conflict' as const, label: '冲突', files: conflicts.value }] : []), { side: 'unstaged' as const, label: '未暂存', files: unstaged.value }, { side: 'staged' as const, label: '已暂存', files: staged.value }])
const rows = computed(() => parseUnifiedDiff(patch.value))
const hunkRows = computed(() => new Map(hunks.value.map((hunk, index) => [hunk.headerLine, { ...hunk, number: index + 1 }])))
const active = computed(() => !!props.session && ['starting', 'running', 'awaiting', 'stopping'].includes(props.session.state))
const disabled = computed(() => loading.value || reading.value || writing.value || conflictBusy.value || operationBusy.value || stale.value || active.value || !!state.value?.blocked || !!props.session?.archived)
const selectedFile = computed(() => state.value?.files.find(file => file.path === selected.value?.path))
const canStage = computed(() => !disabled.value && !!selected.value && !selectedFile.value?.submodule && previewRevision.value === state.value?.revision)
let generation = 0, previewGeneration = 0, checking = false, timer: ReturnType<typeof setInterval> | undefined
function api() { if (!window.desktop) throw new Error('请在桌面应用中操作 Git。'); return window.desktop }
function failure(value: unknown) { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'Git 操作失败。' }
function folders(files: GitFile[]) {
  const result = new Map<string, GitFile[]>()
  for (const file of files) { const at = file.path.lastIndexOf('/'), key = at < 0 ? '' : file.path.slice(0, at); const values = result.get(key) ?? []; values.push(file); result.set(key, values) }
  return [...result].sort(([a], [b]) => a.localeCompare(b))
}
function label(file: GitFile, side: GitSide | 'conflict') { if (side === 'conflict') return '冲突'; const code = file.untracked ? '?' : side === 'staged' ? file.index : file.worktree; return ({ A: '新增', M: '修改', D: '删除', T: '类型变化', U: '冲突', '?': '新文件' } as Record<string, string>)[code] ?? code }
function clearLines() { chosen.value = new Set(); anchor = null; lineShift = false }
function chooseLine(at: number, checked: boolean) {
  if (!canStage.value) return
  const next = new Set(chosen.value), start = lineShift && anchor !== null ? Math.min(anchor, at) : at, end = lineShift && anchor !== null ? Math.max(anchor, at) : at
  for (const line of lines.value) if (line.patchLine >= start && line.patchLine <= end) { if (checked) next.add(line.id); else next.delete(line.id) }
  lineShift = false
  if (next.size > 2000) { error.value = '每次最多选择 2000 个改动行，请缩小范围。'; return }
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
    const target = selected.value, file = target && next.files.find(file => file.path === target.path)
    if (target?.side === 'conflict' && conflicts.value.some(file => file.path === target.path)) await select(target.path, 'conflict')
    else if (target && file?.conflict) await select(target.path, 'conflict')
    else if (target && file && (target.side === 'staged' ? file.index !== ' ' : file.worktree !== ' ')) await select(target.path, target.side === 'conflict' ? 'staged' : target.side)
    else if (target && file) await select(target.path, target.side === 'staged' ? 'unstaged' : 'staged')
    else { selected.value = null; patch.value = '' }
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
async function mutate(kind: 'stage' | 'commit' | 'hunk' | 'lines', hunkId?: string) {
  const id = props.session?.id, revision = state.value?.revision, target = selected.value, seq = generation
  if (!id || !revision || disabled.value) return
  writing.value = true; error.value = ''; notice.value = ''
  try {
    if (kind === 'commit') {
      const result = await api().gitCommit(id, message.value, revision)
      if (seq !== generation) return
      message.value = ''; notice.value = `${result.message} ${result.oid.slice(0, 12)}`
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
      if (kind === 'stage') selected.value = { path: target.path, side: target.side === 'staged' ? 'unstaged' : 'staged' }
    }
  } catch (value) { if (seq === generation) { error.value = failure(value); stale.value = true } }
  finally { if (seq === generation) { writing.value = false; if (!error.value) await refresh() } }
}
watch([() => props.open, () => props.session?.id], () => {
  if (!operationBusy.value) operationOpen.value = false
  generation++; previewGeneration++; loading.value = false; reading.value = false; writing.value = false
  state.value = null; selected.value = null; patch.value = ''; error.value = ''; notice.value = ''; stale.value = false
  hunks.value = []; lines.value = []; clearLines(); hunkUnavailable.value = null
  collapsed.value = {}
  if (props.open) void refresh()
}, { immediate: true })
onMounted(() => { timer = setInterval(() => void check(), 4000); window.addEventListener('focus', check) })
onUnmounted(() => { generation++; previewGeneration++; if (timer) clearInterval(timer); window.removeEventListener('focus', check) })
</script>
<template>
  <PanelFrame :embedded="embedded" :open="open" title="提交" description="" side="right" class="git-panel" @update:open="emit('update:open', $event)">
    <div class="git-workspace">
      <div class="git-toolbar"><div class="workspace-location"><strong>{{ state?.branch || 'Git' }}</strong><code>{{ state?.root || session?.cwd }}</code></div><BButton size="sm" :disabled="loading || writing || conflictBusy || operationBusy" @click="refresh">刷新</BButton></div>
      <p v-if="error" class="inspection-error" role="alert">{{ error }}</p>
      <p v-if="notice" role="status" class="git-notice">{{ notice }}</p>
      <p v-if="stale" class="git-notice">文件或暂存区已变化，请刷新后继续。</p>
      <div v-else-if="state?.operation" class="git-operation-actions"><strong>正在{{ state.operation }}</strong><BButton size="sm" :disabled="operationDisabled" @click="beginOperation('continue')">继续{{ state.operation }}</BButton><BButton size="sm" :disabled="operationDisabled" @click="beginOperation('abort')">中止{{ state.operation }}</BButton></div>
      <p v-else-if="state?.blocked" class="git-notice">{{ state.blocked }}</p>
      <p v-if="active" class="muted">Agent 仍在运行，可查看差异；结束后才能暂存或提交。</p>
      <BSpinner v-if="loading && !state" label="读取 Git 状态" />
      <p v-else-if="state && !state.isGit" class="muted">当前工作目录不属于 Git 仓库。</p>
      <template v-else-if="state?.isGit">
        <div class="git-layout">
          <BScrollArea label="Git 改动文件" class="git-files">
            <section v-for="group in groups" :key="group.side" class="git-file-group" :aria-label="group.label">
              <h3>{{ group.label }} <span class="muted">{{ group.files.length }}</span></h3>
              <p v-if="!group.files.length" class="muted git-empty">{{ group.side === 'staged' ? '选择文件暂存后提交。' : '没有未暂存改动。' }}</p>
              <template v-for="[directory, files] in folders(group.files)" :key="directory">
                <BDisclosureGroup v-if="directory" :label="directory" :open="!collapsed[`${group.side}:${directory}`]" @update:open="collapsed[`${group.side}:${directory}`] = !$event"><BButton v-for="file in files" :key="file.path" variant="ghost" class="git-file" :disabled="loading || writing || conflictBusy" :aria-label="`${group.label} ${file.path}`" :data-selected="selected?.path === file.path && selected.side === group.side || undefined" @click="select(file.path, group.side)"><span>{{ file.path.slice(file.path.lastIndexOf('/') + 1) }}</span><small>{{ label(file, group.side) }}</small></BButton></BDisclosureGroup>
                <BButton v-for="file in directory ? [] : files" :key="file.path" variant="ghost" class="git-file" :disabled="loading || writing || conflictBusy" :aria-label="`${group.label} ${file.path}`" :data-selected="selected?.path === file.path && selected.side === group.side || undefined" @click="select(file.path, group.side)"><span>{{ file.path }}</span><small>{{ label(file, group.side) }}</small></BButton>
              </template>
            </section>
          </BScrollArea>
          <GitConflictPanel v-if="selected?.side === 'conflict' && session" :session="session" :sessions="sessions" :path="selected.path" :revision="state.revision" :refresh-token="conflictRefresh" :stale="stale" :disabled="loading || writing || operationBusy || active || session.archived" @busy="conflictBusy = $event" @changed="conflictChanged" />
          <div v-else class="git-preview">
            <div v-if="selected" class="git-preview-heading"><code>{{ selected.path }}</code><BButton size="sm" :disabled="!canStage" @click="mutate('stage')">{{ selected.side === 'staged' ? '取消暂存文件' : '暂存整个文件' }}</BButton></div>
            <p v-if="selected" class="muted">{{ selected.side === 'staged' ? 'HEAD → 暂存区' : '暂存区 → 工作目录' }}</p>
            <div v-if="lines.length" class="git-line-actions"><BButton size="sm" variant="primary" :disabled="!canStage || !chosen.size" @click="mutate('lines')">{{ selected?.side === 'staged' ? '取消暂存所选行' : '暂存所选行' }}（{{ chosen.size }}）</BButton><BButton v-if="chosen.size" size="sm" variant="ghost" :disabled="writing" @click="clearLines">清除选择</BButton></div>
            <p v-if="lines.length" class="muted git-line-help">完整替换需同时选择删除行与新增行；Shift 可连续选择。</p>
            <BSpinner v-if="reading" label="读取 Git 差异" />
            <BScrollArea v-else-if="patch" label="提交差异" orientation="both" class="git-diff-scroll">
              <div class="diff-content" :data-line-selection="lines.length ? true : undefined">
                <template v-for="row in rows" :key="row.index">
                  <div v-if="row.kind === 'range'" class="git-hunk">
                    <code>{{ row.text }}</code>
                    <BButton v-if="hunkRows.has(row.index)" size="sm" :disabled="!canStage" :aria-label="`${selected?.side === 'staged' ? '取消暂存' : '暂存'}第 ${hunkRows.get(row.index)!.number} 块`" @click="mutate('hunk', hunkRows.get(row.index)!.id)">{{ selected?.side === 'staged' ? '取消暂存此块' : '暂存此块' }}</BButton>
                  </div>
                  <div v-else class="diff-line" :data-change="row.kind" :data-selected="lineRows.has(row.index) && chosen.has(lineRows.get(row.index)!) || undefined"><div v-if="lines.length" class="git-line-choice"><BCheckbox v-if="lineRows.has(row.index)" size="sm" :model-value="chosen.has(lineRows.get(row.index)!)" :disabled="!canStage" :label="`选择${row.kind === 'remove' ? '删除' : '新增'}行 ${row.kind === 'remove' ? row.oldLine : row.newLine}`" @click="lineShift = $event.shiftKey" @update:model-value="chooseLine(row.index, $event)" /></div><span class="git-line-number">{{ row.oldLine }}</span><span class="git-line-number">{{ row.newLine }}</span><code>{{ row.text || ' ' }}</code></div>
                </template>
              </div>
            </BScrollArea>
            <p v-else-if="!selected" class="muted">选择文件查看差异。</p>
            <p v-if="patch && hunkUnavailable && !selectedFile?.submodule" class="muted">{{ truncated ? '差异过长，已截断；暂存操作包含整个文件。' : hunkUnavailable }}</p>
          </div>
        </div>
        <BTextArea v-model="message" label="提交信息" :rows="3" :maxlength="10000" :disabled="writing" placeholder="说明本次改动" />
      </template>
    </div>
    <template #footer><BButton variant="primary" :disabled="disabled || !state?.isGit || !staged.length || !message.trim()" @click="mutate('commit')">{{ writing ? '正在处理…' : `提交已暂存内容（${staged.length}）` }}</BButton></template>
  </PanelFrame>
  <GitOperationPanel v-if="session && state" v-model:open="operationOpen" :session="session" :sessions="sessions" :action="operationAction" :revision="state.revision" :disabled="loading || writing || conflictBusy || active || session.archived" @busy="operationBusy = $event" @finished="operationFinished" />
</template>
