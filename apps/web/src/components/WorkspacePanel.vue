<script setup lang="ts">
import { t } from '../i18n'
import ActionButton from './ActionButton.vue'
import { computed, nextTick, onUnmounted, ref, shallowReactive, watch } from 'vue'
import { BButton, BDisclosureGroup, BTextArea } from '@buddy-ui/vue'
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import ChangeDiffSkeleton from './ChangeDiffSkeleton.vue'
import ChangeWorkspaceLayout from './ChangeWorkspaceLayout.vue'
import type { ChangeScope } from '../change-workspace'
import CodeReviews from './CodeReviews.vue'
import FileEntryIcon from './FileEntryIcon.vue'
import WorkspaceReviewDiff from './WorkspaceReviewDiff.vue'
import type { WorkspaceChanges } from '@kona/shared/protocol'
import { workspaceProjectId, type WorkspaceContext } from '@kona/shared/workspace'
import { splitSourceLines } from '@kona/editor/diff-highlight'
import { parseUnifiedDiff, selectDiffLines, reviewNote, reviewFeedbackBatch, reviewLocation, reviewReferenceRows, unifiedDiffLineCounts, type DiffAnchor, type DiffRow, type DiffSide, type DiffSelection, type ReviewDraftReference, type ReviewFeedback } from '../diff-review'
import { useReviewDrag } from '../use-review-drag'
import { reviewDrafts } from '../review-drafts'

const props = defineProps<{ open: boolean; session: WorkspaceContext | null; fileTarget?: { path: string } | null; reference: ReviewDraftReference | null; available: boolean; sentReviewTarget: { id: string } | null; turnAvailable: boolean }>()
const treeOpen = defineModel<boolean>('treeOpen', { required: true })
const emit = defineEmits<{ 'update:open': [open: boolean]; scope: [scope: ChangeScope]; feedback: [value: ReviewFeedback]; clearReference: []; returnToDraft: []; openFile: [path: string, line?: number]; history: [] }>()

type FileDiff =
  | { state: 'loading' }
  | { state: 'ready'; patch: string; rows: DiffRow[]; counts: ReturnType<typeof unifiedDiffLineCounts> }
  | { state: 'error'; message: string }

const inspector = ref<HTMLElement>()
const projectScope = computed(() => !!props.session && workspaceProjectId(props.session.id) !== null)
const changes = ref<WorkspaceChanges | null>(null), selected = ref(''), error = ref('')
const loading = ref(false)
const expanded = shallowReactive(new Set<string>())
const diffs = shallowReactive(new Map<string, FileDiff>())
const files = computed(() => (changes.value?.files ?? []).map(file => ({ ...file, diff: diffs.get(file.path) })))
const large = computed(() => files.value.length > 50)
const previewFiles = computed(() => files.value.filter(file => expanded.has(file.path) && (!large.value || file.path === selected.value)))
const treeFiles = computed(() => files.value.map(file => {
  const counts = file.diff?.state === 'ready' ? file.diff.counts : undefined
  return { path: file.path, status: file.status, stats: counts ? { ...counts, binary: false } : undefined }
}))
const selectedIndex = computed(() => changes.value?.files.findIndex(file => file.path === selected.value) ?? -1)
function filename(path: string) { return path.split('/').at(-1) ?? path }
function directory(path: string) { return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '' }
const comment = ref(''), anchor = ref<DiffAnchor | null>(null), selection = ref<DiffSelection | null>(null), extending = ref(false)
const { preview: drag, start: startReviewDrag, cancel: cancelReviewDrag } = useReviewDrag()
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
function clearSelection(): void {
  cancelReviewDrag()
  anchor.value = null; selection.value = null; extending.value = false; comment.value = ''; commentError.value = ''
}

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
    if (focus) file?.querySelector<HTMLElement>('.review-open-file')?.focus({ preventScroll: true })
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
    } else if (props.fileTarget?.path) error.value = t('当前比较范围内没有 {0} 的差异。', { 0: props.fileTarget.path })
    else if (!selected.value && result.files[0] && !referenceNote.value) {
      selected.value = result.files[0].path
      expanded.add(selected.value)
    }
    if (large.value) for (const path of expanded) if (path !== selected.value) expanded.delete(path)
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

function selectFile(path: string, focus = false) {
  emit('clearReference')
  if (selected.value !== path) {
    clearSelection()
    selected.value = path
    if (large.value) { expanded.clear(); diffs.clear() }
  }
  expanded.add(path)
  void loadDiff(path)
  revealFile(path, focus)
}
function adjacent(offset: number) {
  const file = changes.value?.files[selectedIndex.value + offset]
  if (file) selectFile(file.path, true)
}
function startDrag(event: PointerEvent, path: string) {
  const diff = diffs.get(path)
  if (diff?.state === 'ready') startReviewDrag(event, diff.rows, (row, side, down, start) => {
    if (diffs.get(path) === diff) pick(path, row, side, down, start)
  })
}
function pick(path: string, row: DiffRow, side: DiffSide, event: MouseEvent, start?: DiffAnchor): void {
  if (event.metaKey || event.ctrlKey) {
    if (row.newLine !== null) emit('openFile', path, row.newLine)
    return
  }
  const diff = diffs.get(path)
  if (diff?.state !== 'ready') return
  if (selected.value !== path) { clearSelection(); selected.value = path }
  const target = { index: row.index, side }
  try {
    const origin = start ?? ((event.shiftKey || extending.value) && anchor.value ? anchor.value : target)
    selection.value = selectDiffLines(diff.rows, origin, target)
    anchor.value = origin; extending.value = false; commentError.value = ''; error.value = ''
    void nextTick(() => {
      const form = inspector.value?.querySelector('.review-comment')
      form?.querySelector('textarea')?.focus({ preventScroll: true })
      form?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause)
    if (selection.value) commentError.value = detail
    else error.value = detail
  }
}
function addNote(): boolean {
  const diff = selectedDiff.value
  if (!props.session || !selection.value || loading.value || diff?.state !== 'ready') return false
  try {
    if (notes.value.length >= 20) throw new Error(t('每批最多添加 20 条批注。'))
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
      : { text: selected.value ? t('请检查文件 {0} 的改动，', { 0: JSON.stringify(selected.value) }) : t('请检查当前工作目录的改动，') }
    emit('feedback', { sessionId: props.session.id, ...batch })
    delete drafts.value[props.session.id]
    emit('update:open', false)
  } catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause) }
}
async function loadWorkspaceContext(filePath: string): Promise<string[] | null> {
  const id = props.session?.id
  if (!id || !window.desktop) return null
  const preview = await window.desktop.readWorkspaceFile(id, filePath)
  return preview.kind === 'text' ? splitSourceLines(preview.text) : null
}
</script>

<template>
  <ChangeWorkspaceLayout v-model:tree-open="treeOpen" scope="session" :files="treeFiles" :selected="selected" :loading="loading" :turn-available="turnAvailable"
    :totals="changes?.totals" :summary-hint="changes?.note" :refresh-disabled="loading"
    @scope="emit('scope', $event)" @select="path => selectFile(path)" @open-file="emit('openFile', $event)" @refresh="refresh">
    <div ref="inspector" class="workspace-inspector">
      <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
      <ChangeDiffSkeleton v-if="loading" variant="panel" :label="t('读取工作目录')" />
      <template v-else-if="changes">
        <p v-if="!changes.isGit" class="muted">{{ changes.note }}</p>
        <p v-else-if="!changes.files.length" class="muted">{{ t('没有文件改动。') }}</p>
        <div v-else class="review-file-list">
          <article v-for="file in previewFiles" :key="file.path" class="review-file" @pointerdown="startDrag($event, file.path)" :data-review-file="file.path" :aria-label="file.path">
            <header class="review-file-header" data-expanded>
              <BButton variant="ghost" size="sm" class="review-open-file" :aria-label="t('打开文件 {0}', { 0: file.path })"
                :disabled="file.status.startsWith('D')" @click.stop="emit('openFile', file.path)">
                <FileEntryIcon :path="file.path" /><span>{{ filename(file.path) }}</span>
              </BButton>
              <span class="review-file-directory">{{ directory(file.path) }}</span>
              <span v-if="file.diff?.state === 'ready' && file.diff.counts" class="git-line-stats">
                <span v-if="file.diff.counts.additions" class="git-additions">+{{ file.diff.counts.additions }}</span>
                <span v-if="file.diff.counts.deletions" class="git-deletions">−{{ file.diff.counts.deletions }}</span>
              </span>
              <span v-else class="git-status">{{ file.status }}</span>
              <template v-if="selected === file.path && files.length > 1">
                <ActionButton variant="ghost" size="sm" icon-only :label="t('上一个变更文件')" :disabled="selectedIndex <= 0" @click="adjacent(-1)"><ChevronLeft aria-hidden="true" /></ActionButton>
                <ActionButton variant="ghost" size="sm" icon-only :label="t('下一个变更文件')" :disabled="selectedIndex >= files.length - 1" @click="adjacent(1)"><ChevronRight aria-hidden="true" /></ActionButton>
              </template>
            </header>
            <div class="review-file-body">
              <ChangeDiffSkeleton v-if="!file.diff || file.diff.state === 'loading'" variant="diff" :label="t('读取差异')" />
              <div v-else-if="file.diff.state === 'error'" class="review-file-error">
                <p role="alert" class="inspection-error">{{ file.diff.message }}</p>
                <BButton size="sm" @click="diffs.delete(file.path); loadDiff(file.path)">{{ t('重试') }}</BButton>
              </div>
              <WorkspaceReviewDiff v-else :rows="file.diff.rows" :file-path="file.path"
                :dragging="drag?.rows === file.diff.rows" :selection="drag?.rows === file.diff.rows ? drag.range : selected === file.path ? selection : null"
                :reference-rows="referenceNote?.path === file.path ? referenceRows : []" :reference-side="referenceNote?.side"
                :load-context="file.status === 'D' ? undefined : () => loadWorkspaceContext(file.path)"
                @pick="(row, side, event) => pick(file.path, row, side, event)" @open-line="emit('openFile', file.path, $event)">
                <template #comment>
                  <div v-if="selection" class="review-comment">
                    <div class="review-selection">
                      <span>{{ reviewLocation(selection) }}</span>
                      <BButton size="sm" variant="ghost" :aria-pressed="extending" @click="extending = !extending">{{ extending ? t('点击终点行号') : t('选择范围') }}</BButton>
                      <BButton size="sm" variant="ghost" @click="clearSelection">{{ t('取消选择') }}</BButton>
                    </div>
                    <BTextArea v-model="comment" :label="t('修改建议')" hidden-label :placeholder="t('写下修改建议…')" :maxlength="4000" :rows="3" />
                    <p v-if="commentError" role="alert" class="inspection-error">{{ commentError }}</p>
                    <BButton class="review-add-comment" size="sm" :disabled="!comment.trim() || loading || loadingDiff || notes.length >= 20" @click="addNote">{{ t('添加批注') }}</BButton>
                  </div>
                </template>
              </WorkspaceReviewDiff>
            </div>
          </article>
        </div>
      </template>
      <article v-if="referenceReady && referenceNote && !referenceRows.length" class="review-note review-reference" data-review-destination tabindex="-1">
        <strong>{{ referenceNote.path }} · {{ reviewLocation(referenceNote) }}</strong>
        <p role="status" class="muted">{{ error || referenceDiff?.state === 'error' ? t('无法核对当前差异。以下是批注时的片段。') : t('原差异已变化或不再可见。以下是批注时的片段。') }}</p>
        <pre>{{ referenceNote.code }}</pre>
      </article>
      <CodeReviews v-if="session && !projectScope" :session-id="session.id" :open="open" :available="available" :running="running" :target="sentReviewTarget" :focus-ready="!loading && !loadingDiff" @open-file="emit('openFile', $event)" />
      <div v-if="notes.length" class="review-notes" :aria-label="t('代码批注')">
        <article v-for="note in notes" :key="note.id" class="review-note"><strong>{{ note.path }}</strong><span class="muted">{{ reviewLocation(note) }}</span><p>{{ note.comment }}</p><p v-if="note.stale" class="muted">{{ t('差异已变化，此批注保留原审阅片段。') }}</p><BDisclosureGroup :label="t('审阅片段')"><pre>{{ note.code }}</pre></BDisclosureGroup><BButton variant="ghost" size="sm" :aria-label="t('移除 {0} {1} 的批注', { 0: note.path, 1: reviewLocation(note) })" @click="removeNote(note.id)">{{ t('移除批注') }}</BButton></article>
      </div>
    </div>
    <template #footer>
      <BButton v-if="referenceNote" size="sm" @click="emit('returnToDraft')">{{ t('返回草稿') }}</BButton>
      <BButton v-if="!referenceNote || notes.length || selection" :disabled="loading || loadingDiff || (!notes.length && !changes?.files.length)" @click="feedback">{{ notes.length || selection && comment.trim() ? t('加入反馈草稿{0}', { 0: notes.length ? `（${notes.length}）` : '' }) : t('反馈给 Agent') }}</BButton>
    </template>
  </ChangeWorkspaceLayout>
</template>
