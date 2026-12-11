<script setup lang="ts">
import ActionButton from './ActionButton.vue'
import { computed, nextTick, onUnmounted, ref, shallowReactive, watch } from 'vue'
import { BButton, BDisclosureGroup, BPopover, BSpinner, BTextArea } from '@buddy-ui/vue'
import { ChevronDown, ChevronRight, ChevronUp, File, GitBranch, RefreshCw } from '@lucide/vue'
import PanelFrame from './PanelFrame.vue'
import CodeReviews from './CodeReviews.vue'
import WorkspaceReviewDiff from './WorkspaceReviewDiff.vue'
import type { WorkspaceChanges } from '../../../shared/protocol'
import { workspaceProjectId, type WorkspaceContext } from '../../../shared/workspace'
import { parseUnifiedDiff, selectDiffLines, reviewNote, reviewFeedbackBatch, reviewLocation, reviewReferenceRows, unifiedDiffLineCounts, type DiffAnchor, type DiffRow, type DiffSide, type DiffSelection, type ReviewDraftReference, type ReviewFeedback } from '../diff-review'
import { reviewDrafts } from '../review-drafts'

const props = defineProps<{ open: boolean; session: WorkspaceContext | null; embedded?: boolean; fileTarget?: { path: string } | null; reference: ReviewDraftReference | null; available: boolean; sentReviewTarget: { id: string } | null }>()
const emit = defineEmits<{ 'update:open': [open: boolean]; feedback: [value: ReviewFeedback]; clearReference: []; returnToDraft: []; openFile: [path: string, line?: number]; history: [] }>()

type FileDiff =
  | { state: 'loading' }
  | { state: 'ready'; patch: string; rows: DiffRow[]; counts: ReturnType<typeof unifiedDiffLineCounts> }
  | { state: 'error'; message: string }

const inspector = ref<HTMLElement>()
const projectScope = computed(() => !!props.session && workspaceProjectId(props.session.id) !== null)
const changes = ref<WorkspaceChanges | null>(null), selected = ref(''), error = ref('')
const loading = ref(false)
const scopeOpen = ref(false)
const expanded = shallowReactive(new Set<string>())
const diffs = shallowReactive(new Map<string, FileDiff>())
const files = computed(() => (changes.value?.files ?? []).map(file => ({ ...file, diff: diffs.get(file.path) })))
const selectedIndex = computed(() => changes.value?.files.findIndex(file => file.path === selected.value) ?? -1)
function filename(path: string) { return path.split('/').at(-1) ?? path }
function directory(path: string) { return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '' }
const comment = ref(''), anchor = ref<DiffAnchor | null>(null), selection = ref<DiffSelection | null>(null), extending = ref(false)
const commentError = ref('')
const drafts = reviewDrafts
const notes = computed(() => props.session ? drafts.value[props.session.id] ?? [] : [])
let revision = 0
const selectedDiff = computed(() => diffs.get(selected.value))
const loadingDiff = computed(() => expanded.has(selected.value) && (!selectedDiff.value || selectedDiff.value.state === 'loading'))
const referenceNote = computed(() => props.reference?.note)
const referenceDiff = computed(() => diffs.get(referenceNote.value?.path ?? ''))
const running = computed(() => ['starting', 'running', 'awaiting', 'stopping'].includes(props.session?.state ?? ''))
const referenceRows = computed(() => {
  const note = referenceNote.value, diff = referenceDiff.value
  return note && diff?.state === 'ready' ? reviewReferenceRows(note, diff.patch, diff.rows) : []
})
const referenceReady = computed(() => {
  const note = referenceNote.value, diff = referenceDiff.value
  return props.open && !!note && !loading.value && (!expanded.has(note.path) || !!diff && diff.state !== 'loading')
})
watch([referenceReady, referenceRows, referenceNote], ([ready]) => {
  if (!ready) return
  const destination = inspector.value?.querySelector<HTMLElement>('[data-review-destination]')
  destination?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  destination?.focus({ preventScroll: true })
}, { flush: 'post' })
function clearSelection(): void { anchor.value = null; selection.value = null; extending.value = false; comment.value = ''; commentError.value = '' }

async function loadDiff(path: string): Promise<void> {
  const id = props.session?.id
  if (!id || !window.desktop || diffs.has(path)) return
  const request = { state: 'loading' } as const
  diffs.set(path, request)
  try {
    const patch = await window.desktop.diff(id, path)
    if (diffs.get(path) !== request) return
    diffs.set(path, { state: 'ready', patch, rows: parseUnifiedDiff(patch), counts: unifiedDiffLineCounts(patch) })
    if (drafts.value[id]) drafts.value[id] = drafts.value[id]!.map(note => note.path === path ? { ...note, stale: note.patch !== patch } : note)
  } catch (cause) {
    if (diffs.get(path) === request) diffs.set(path, { state: 'error', message: cause instanceof Error ? cause.message : String(cause) })
  }
}

function revealFile(path: string, focus = false) {
  void nextTick(() => {
    if (!props.open) return
    const file = inspector.value?.querySelector<HTMLElement>(`[data-review-file="${CSS.escape(path)}"]`)
    file?.scrollIntoView({ block: 'nearest' })
    if (focus) file?.querySelector<HTMLElement>('.review-file-toggle')?.focus({ preventScroll: true })
  })
}

async function refresh(): Promise<void> {
  const id = props.session?.id
  if (!id || !window.desktop) return
  const current = ++revision
  const target = referenceNote.value?.path ?? props.fileTarget?.path
  error.value = ''; loading.value = true; diffs.clear(); clearSelection()
  try {
    const result = await window.desktop.changes(id)
    if (current !== revision) return
    changes.value = result
    const paths = new Set(result.files.map(file => file.path))
    if (drafts.value[id]) drafts.value[id] = drafts.value[id]!.map(note => ({ ...note, stale: note.stale || !paths.has(note.path) }))
    for (const path of expanded) if (!paths.has(path)) expanded.delete(path)
    if (!paths.has(selected.value)) selected.value = ''
    if (target && paths.has(target)) {
      expanded.add(target)
      selected.value = target
    } else if (props.fileTarget?.path) error.value = `当前比较范围内没有 ${props.fileTarget.path} 的差异。`
    const queue = new Set([selected.value, ...expanded])
    loading.value = false
    if (target && expanded.has(target)) revealFile(target)
    for (const path of queue) {
      if (current !== revision) return
      if (expanded.has(path)) await loadDiff(path)
    }
  } catch (cause) {
    if (current === revision) {
      changes.value = null
      expanded.clear()
      error.value = cause instanceof Error ? cause.message : String(cause)
    }
  } finally {
    if (current === revision) loading.value = false
  }
}
watch([() => props.open, () => props.session?.id, () => props.reference, () => props.fileTarget], ([open, id, reference, target], [wasOpen, previousId, previousReference, previousTarget]) => {
  if (open !== wasOpen || id !== previousId) {
    revision++; diffs.clear(); clearSelection(); loading.value = false; changes.value = null; error.value = ''
    if (id !== previousId) { expanded.clear(); selected.value = '' }
    if (open) void refresh()
  } else if (open && (reference && reference !== previousReference || target !== previousTarget)) void refresh()
}, { immediate: true })
onUnmounted(() => { revision++; diffs.clear() })

function toggleFile(path: string) {
  emit('clearReference')
  if (expanded.has(path)) {
    expanded.delete(path); diffs.delete(path)
    if (selected.value === path) { selected.value = ''; clearSelection() }
    return
  }
  if (!selection.value) selected.value = path
  expanded.add(path)
  void loadDiff(path)
}
function adjacent(offset: number) {
  const file = changes.value?.files[selectedIndex.value + offset]
  if (!file) return
  emit('clearReference')
  clearSelection(); selected.value = file.path
  expanded.add(file.path); void loadDiff(file.path)
  revealFile(file.path, true)
}
function pick(path: string, row: DiffRow, side: DiffSide, event: MouseEvent): void {
  if (event.metaKey || event.ctrlKey) {
    if (row.newLine !== null) emit('openFile', path, row.newLine)
    return
  }
  const diff = diffs.get(path)
  if (diff?.state !== 'ready') return
  if (selected.value !== path) { clearSelection(); selected.value = path }
  const target = { index: row.index, side }
  try {
    const origin = (event.shiftKey || extending.value) && anchor.value ? anchor.value : target
    selection.value = selectDiffLines(diff.rows, origin, target)
    anchor.value = origin; extending.value = false; commentError.value = ''
  } catch (cause) { commentError.value = cause instanceof Error ? cause.message : String(cause) }
}
function addNote(): boolean {
  const diff = selectedDiff.value
  if (!props.session || !selection.value || loading.value || diff?.state !== 'ready') return false
  try {
    if (notes.value.length >= 20) throw new Error('每批最多添加 20 条批注。')
    const next = reviewNote(crypto.randomUUID(), selected.value, diff.patch, selection.value, comment.value)
    drafts.value[props.session.id] = [...notes.value, next]; clearSelection(); error.value = ''; return true
  } catch (cause) { commentError.value = cause instanceof Error ? cause.message : String(cause); return false }
}
function removeNote(id: string): void { if (props.session) drafts.value[props.session.id] = notes.value.filter(note => note.id !== id) }
function feedback(): void {
  if (!props.session || loading.value || loadingDiff.value) return
  if (selection.value && comment.value.trim() && !addNote()) return
  try {
    const batch = notes.value.length
      ? reviewFeedbackBatch(notes.value)
      : { text: selected.value ? `请检查文件 ${JSON.stringify(selected.value)} 的改动，` : '请检查当前工作目录的改动，' }
    emit('feedback', { sessionId: props.session.id, ...batch })
    delete drafts.value[props.session.id]
    emit('update:open', false)
  } catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause) }
}
</script>

<template>
  <PanelFrame :embedded="embedded" :open="open" title="工作目录" description="" side="right" class="review-panel" @update:open="emit('update:open', $event)">
    <div ref="inspector" class="workspace-inspector">
      <div class="review-toolbar">
        <span class="review-branch" :title="session?.cwd"><GitBranch aria-hidden="true" />{{ changes?.branch || session?.cwd.split('/').at(-1) || '工作目录' }}</span>
        <span v-if="files.length" class="review-file-count">{{ files.length }} 个文件</span>
        <BPopover v-model:open="scopeOpen" label="改动比较范围" :width="300" align="end">
          <template #trigger>
            <BButton size="sm" variant="ghost" class="review-scope" aria-label="改动比较范围">{{ projectScope ? '工作区改动' : '会话改动' }}<ChevronDown aria-hidden="true" /></BButton>
          </template>
          <p class="muted">{{ changes?.note || '读取当前工作目录的改动。' }}</p>
          <div v-if="embedded" class="review-scope-actions">
            <BButton variant="ghost" size="sm" @click="scopeOpen = false; emit('history')">分支与提交比较</BButton>
          </div>
        </BPopover>
        <ActionButton size="sm" variant="ghost" icon-only label="刷新改动" :disabled="loading" @click="refresh"><RefreshCw aria-hidden="true" /></ActionButton>
      </div>
      <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
      <BSpinner v-if="loading" label="读取工作目录" />
      <template v-else-if="changes">
        <p v-if="!changes.isGit" class="muted">{{ changes.note }}</p>
        <p v-else-if="!changes.files.length" class="muted">没有文件改动。</p>
        <div v-else class="review-file-list" role="group" :aria-label="projectScope ? '项目改动文件' : '会话改动文件'">
          <article v-for="file in files" :key="file.path" class="review-file" :data-review-file="file.path" :aria-label="file.path">
            <header class="review-file-header" :data-expanded="expanded.has(file.path) || undefined" @click="toggleFile(file.path)">
              <BButton variant="ghost" size="sm" icon-only class="review-file-toggle" :aria-label="file.path"
                :title="expanded.has(file.path) ? '收起差异' : '展开差异'" :aria-expanded="expanded.has(file.path)" @click.stop="toggleFile(file.path)">
                <component :is="expanded.has(file.path) ? ChevronDown : ChevronRight" aria-hidden="true" />
              </BButton>
              <BButton variant="ghost" size="sm" class="review-open-file" :aria-label="`打开文件 ${file.path}`" :title="file.path"
                :disabled="file.status.startsWith('D')" @click.stop="emit('openFile', file.path)">
                <File aria-hidden="true" /><span>{{ filename(file.path) }}</span>
              </BButton>
              <span class="review-file-directory" :title="file.path">{{ directory(file.path) }}</span>
              <span v-if="file.diff?.state === 'ready' && file.diff.counts" class="git-line-stats">
                <span v-if="file.diff.counts.additions" class="git-additions">+{{ file.diff.counts.additions }}</span>
                <span v-if="file.diff.counts.deletions" class="git-deletions">−{{ file.diff.counts.deletions }}</span>
              </span>
              <span v-else class="git-status">{{ file.status }}</span>
              <template v-if="selected === file.path && expanded.has(file.path) && files.length > 1">
                <ActionButton variant="ghost" size="sm" icon-only label="上一个改动文件" :disabled="selectedIndex <= 0" @click.stop="adjacent(-1)"><ChevronUp aria-hidden="true" /></ActionButton>
                <ActionButton variant="ghost" size="sm" icon-only label="下一个改动文件" :disabled="selectedIndex >= files.length - 1" @click.stop="adjacent(1)"><ChevronDown aria-hidden="true" /></ActionButton>
              </template>
            </header>
            <div v-if="expanded.has(file.path)" class="review-file-body">
              <BSpinner v-if="!file.diff || file.diff.state === 'loading'" label="读取差异" />
              <div v-else-if="file.diff.state === 'error'" class="review-file-error">
                <p role="alert" class="inspection-error">{{ file.diff.message }}</p>
                <BButton size="sm" @click="diffs.delete(file.path); loadDiff(file.path)">重试</BButton>
              </div>
              <WorkspaceReviewDiff v-else :rows="file.diff.rows" :selection="selected === file.path ? selection : null"
                :reference-rows="referenceNote?.path === file.path ? referenceRows : []" :reference-side="referenceNote?.side"
                @pick="(row, side, event) => pick(file.path, row, side, event)" @open-line="emit('openFile', file.path, $event)">
                <template #comment>
                  <div v-if="selection" class="review-comment">
                    <div class="review-selection">
                      <span>{{ reviewLocation(selection) }}</span>
                      <BButton size="sm" variant="ghost" :aria-pressed="extending" @click="extending = !extending">{{ extending ? '点击终点行号' : '选择范围' }}</BButton>
                      <BButton size="sm" variant="ghost" @click="clearSelection">取消选择</BButton>
                    </div>
                    <BTextArea v-model="comment" label="修改建议" hidden-label placeholder="写下修改建议…" :maxlength="4000" :rows="3" />
                    <p v-if="commentError" role="alert" class="inspection-error">{{ commentError }}</p>
                    <BButton class="review-add-comment" size="sm" :disabled="!comment.trim() || loading || loadingDiff || notes.length >= 20" @click="addNote">添加批注</BButton>
                  </div>
                </template>
              </WorkspaceReviewDiff>
            </div>
          </article>
        </div>
      </template>
      <article v-if="referenceReady && referenceNote && !referenceRows.length" class="review-note review-reference" data-review-destination tabindex="-1">
        <strong>{{ referenceNote.path }} · {{ reviewLocation(referenceNote) }}</strong>
        <p role="status" class="muted">{{ error || referenceDiff?.state === 'error' ? '无法核对当前差异。以下是批注时的片段。' : '原差异已变化或不再可见。以下是批注时的片段。' }}</p>
        <pre>{{ referenceNote.code }}</pre>
      </article>
      <CodeReviews v-if="session && !projectScope" :session-id="session.id" :open="open" :available="available" :running="running" :target="sentReviewTarget" :focus-ready="!loading && !loadingDiff" @open-file="emit('openFile', $event)" />
      <div v-if="notes.length" class="review-notes" aria-label="代码批注">
        <article v-for="note in notes" :key="note.id" class="review-note"><strong>{{ note.path }}</strong><span class="muted">{{ reviewLocation(note) }}</span><p>{{ note.comment }}</p><p v-if="note.stale" class="muted">差异已变化，此批注保留原审阅片段。</p><BDisclosureGroup label="审阅片段"><pre>{{ note.code }}</pre></BDisclosureGroup><BButton variant="ghost" size="sm" :aria-label="`移除 ${note.path} ${reviewLocation(note)} 的批注`" @click="removeNote(note.id)">移除批注</BButton></article>
      </div>
    </div>
    <template #footer>
      <BButton v-if="referenceNote" size="sm" @click="emit('returnToDraft')">返回草稿</BButton>
      <BButton v-if="!referenceNote || notes.length || selection" :disabled="loading || loadingDiff || (!notes.length && !changes?.files.length)" @click="feedback">{{ notes.length || selection && comment.trim() ? `加入反馈草稿${notes.length ? `（${notes.length}）` : ''}` : '反馈给 Agent' }}</BButton>
    </template>
  </PanelFrame>
</template>
