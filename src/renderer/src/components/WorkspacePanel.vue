<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { BButton, BDisclosureGroup, BPopover, BScrollArea, BSpinner, BTextArea } from '@buddy-ui/vue'
import { ChevronDown, ChevronRight, ChevronUp, File, GitBranch, RefreshCw } from '@lucide/vue'
import PanelFrame from './PanelFrame.vue'
import CodeReviews from './CodeReviews.vue'
import type { Session, WorkspaceChanges } from '../../../shared/protocol'
import { parseUnifiedDiff, selectDiffLines, reviewNote, reviewFeedbackBatch, reviewLocation, reviewReferenceRows, type DiffAnchor, type DiffRow, type DiffSide, type DiffSelection, type ReviewDraftReference, type ReviewFeedback } from '../diff-review'
import { reviewDrafts } from '../review-drafts'

const props = defineProps<{ open: boolean; session: Session | null; embedded?: boolean; fileTarget?: { path: string } | null; reference: ReviewDraftReference | null; available: boolean; sentReviewTarget: { id: string } | null }>()
const emit = defineEmits<{ 'update:open': [open: boolean]; feedback: [value: ReviewFeedback]; clearReference: []; returnToDraft: []; openFile: [path: string]; view: [value: 'commit' | 'history'] }>()
const inspector = ref<HTMLElement>()
const changes = ref<WorkspaceChanges | null>(null), selected = ref(''), patch = ref(''), error = ref('')
const loading = ref(false), loadingDiff = ref(false)
const scopeOpen = ref(false)
const selectedIndex = computed(() => changes.value?.files.findIndex(file => file.path === selected.value) ?? -1)
const diffStats = computed(() => ({ additions: lines.value.filter(row => row.kind === 'add').length, deletions: lines.value.filter(row => row.kind === 'remove').length }))
function filename(path: string) { return path.split('/').at(-1) ?? path }
function directory(path: string) { return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '' }
function adjacent(offset: number) { const file = changes.value?.files[selectedIndex.value + offset]; if (file) selectFile(file.path) }
function changeScope(view: 'commit' | 'history') { scopeOpen.value = false; emit('view', view) }
const comment = ref(''), anchor = ref<DiffAnchor | null>(null), selection = ref<DiffSelection | null>(null), extending = ref(false)
const drafts = reviewDrafts
const notes = computed(() => props.session ? drafts.value[props.session.id] ?? [] : [])
let revision = 0, diffRevision = 0
const lines = computed(() => parseUnifiedDiff(patch.value))
const selectedRows = computed(() => new Set(selection.value?.rows.map(row => row.index) ?? []))
const referenceNote = computed(() => props.reference?.note)
const running = computed(() => ['starting', 'running', 'awaiting', 'stopping'].includes(props.session?.state ?? ''))
const referenceRows = computed(() => {
  const note = referenceNote.value
  return note && !loading.value && !loadingDiff.value && selected.value === note.path ? reviewReferenceRows(note, patch.value, lines.value) : []
})
const referencedRows = computed(() => new Set(referenceRows.value.map(row => row.index)))
const referenceReady = computed(() => props.open && !!referenceNote.value && !loading.value && !loadingDiff.value)
watch([referenceReady, referenceRows, referenceNote], ([ready]) => {
  if (!ready) return
  const destination = inspector.value?.querySelector<HTMLElement>('[data-review-destination]')
  destination?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  destination?.focus({ preventScroll: true })
}, { flush: 'post' })
function clearSelection(): void { anchor.value = null; selection.value = null; extending.value = false; comment.value = '' }
function clearDiff(): void { diffRevision++; loadingDiff.value = false; patch.value = ''; clearSelection() }
async function refresh(): Promise<void> {
  const id = props.session?.id, current = ++revision
  if (!id || !window.desktop) return
  const path = referenceNote.value?.path ?? props.fileTarget?.path ?? selected.value
  error.value = ''; loading.value = true; clearDiff()
  try {
    const result = await window.desktop.changes(id)
    if (current !== revision) return
    changes.value = result
    if (drafts.value[id]) drafts.value[id] = drafts.value[id]!.map(note => ({ ...note, stale: note.stale || !result.files.some(file => file.path === note.path) }))
    if (path && result.files.some(file => file.path === path)) await select(path)
    else { selected.value = ''; patch.value = ''; if (props.fileTarget?.path) error.value = `当前比较范围内没有 ${props.fileTarget.path} 的差异。` }
  } catch (cause) { if (current === revision) error.value = cause instanceof Error ? cause.message : String(cause) }
  finally { if (current === revision) loading.value = false }
}
async function select(path: string): Promise<void> {
  const id = props.session?.id, current = ++diffRevision
  if (!id || !window.desktop) return
  selected.value = path; patch.value = ''; loadingDiff.value = true; error.value = ''; clearSelection()
  try {
    const output = await window.desktop.diff(id, path)
    if (current !== diffRevision) return
    patch.value = output
    if (drafts.value[id]) drafts.value[id] = drafts.value[id]!.map(note => note.path === path ? { ...note, stale: note.patch !== output } : note)
  }
  catch (cause) { if (current === diffRevision) error.value = cause instanceof Error ? cause.message : String(cause) }
  finally { if (current === diffRevision) loadingDiff.value = false }
}
watch([() => props.open, () => props.session?.id, () => props.reference], ([open, id, reference], [wasOpen, previousId]) => {
  if (open !== wasOpen || id !== previousId) {
    revision++; clearDiff(); loading.value = false; selected.value = ''; changes.value = null; error.value = ''
    if (open) void refresh()
  } else if (open && reference) void refresh()
}, { immediate: true })
watch(() => props.fileTarget, target => { if (props.open && target) void refresh() })
onUnmounted(() => { revision++; diffRevision++ })
function selectFile(path: string) {
  emit('clearReference')
  if (path === selected.value) { selected.value = ''; clearDiff(); return }
  void select(path)
}
function pick(row: DiffRow, side: DiffSide, event: MouseEvent): void {
  const target = { index: row.index, side }
  try {
    const origin = (event.shiftKey || extending.value) && anchor.value ? anchor.value : target
    selection.value = selectDiffLines(lines.value, origin, target)
    anchor.value = origin; extending.value = false; error.value = ''
  } catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause) }
}
function addNote(): boolean {
  if (!props.session || !selection.value || loading.value || loadingDiff.value) return false
  try {
    if (notes.value.length >= 20) throw new Error('每批最多添加 20 条批注。')
    const next = reviewNote(crypto.randomUUID(), selected.value, patch.value, selection.value, comment.value)
    drafts.value[props.session.id] = [...notes.value, next]; clearSelection(); error.value = ''; return true
  } catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause); return false }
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
  <PanelFrame :embedded="embedded" :inline="embedded" :open="open" title="工作目录" description="" side="right" class="review-panel" @update:open="emit('update:open', $event)">
    <div ref="inspector" class="workspace-inspector">
      <div class="review-toolbar"><span class="review-branch" :title="session?.cwd"><GitBranch aria-hidden="true" />{{ changes?.branch || session?.cwd.split('/').at(-1) || '工作目录' }}</span><BPopover v-model:open="scopeOpen" label="改动比较范围" :width="300" align="end"><template #trigger><BButton size="sm" variant="ghost" class="review-scope" aria-label="改动比较范围">会话改动<ChevronDown aria-hidden="true" /></BButton></template><p class="muted">{{ changes?.note || '读取当前会话工作目录的改动。' }}</p><div v-if="embedded" class="review-scope-actions"><BButton variant="ghost" size="sm" @click="changeScope('commit')">未暂存与已暂存</BButton><BButton variant="ghost" size="sm" @click="changeScope('history')">分支与提交比较</BButton></div></BPopover><BButton size="sm" variant="ghost" icon-only aria-label="刷新改动" title="刷新改动" :disabled="loading" @click="refresh"><RefreshCw aria-hidden="true" /></BButton></div>
      <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
      <BSpinner v-if="loading" label="读取工作目录" />
      <template v-else-if="changes">
        <p v-if="!changes.isGit" class="muted">{{ changes.note }}</p>
        <p v-else-if="!changes.files.length" class="muted">没有文件改动。</p>
        <template v-else>
          <BScrollArea label="会话改动文件" class="review-file-scroll"><div class="changed-file-list"><BButton v-for="file in changes.files" :key="file.path" :aria-label="file.path" :title="file.path" :aria-expanded="selected === file.path" variant="ghost" class="changed-file" :disabled="loading" :data-selected="selected === file.path || undefined" @click="selectFile(file.path)"><component :is="selected === file.path ? ChevronDown : ChevronRight" aria-hidden="true" /><File aria-hidden="true" /><span class="changed-file-name">{{ filename(file.path) }}</span><span v-if="directory(file.path)" class="changed-file-directory">{{ directory(file.path) }}</span><span class="git-status">{{ file.status }}</span></BButton></div></BScrollArea>
        </template>
      </template>
      <div v-if="selected" class="review-file-heading"><BButton variant="ghost" size="sm" class="review-open-file" :title="selected" :aria-label="`打开文件 ${selected}`" @click="emit('openFile', selected)"><File aria-hidden="true" /><span>{{ selected }}</span></BButton><span v-if="patch" class="git-line-stats"><span class="git-additions">+{{ diffStats.additions }}</span><span class="git-deletions">−{{ diffStats.deletions }}</span></span><BButton variant="ghost" size="sm" icon-only aria-label="上一个改动文件" title="上一个文件" :disabled="selectedIndex <= 0" @click="adjacent(-1)"><ChevronUp aria-hidden="true" /></BButton><BButton variant="ghost" size="sm" icon-only aria-label="下一个改动文件" title="下一个文件" :disabled="selectedIndex < 0 || selectedIndex >= (changes?.files.length ?? 0) - 1" @click="adjacent(1)"><ChevronDown aria-hidden="true" /></BButton></div>
      <article v-if="referenceReady && referenceNote && !referenceRows.length" class="review-note review-reference" data-review-destination tabindex="-1">
        <strong>{{ referenceNote.path }} · {{ reviewLocation(referenceNote) }}</strong>
        <p role="status" class="muted">{{ error ? '无法核对当前差异。以下是批注时的片段。' : '原差异已变化或不再可见。以下是批注时的片段。' }}</p>
        <pre>{{ referenceNote.code }}</pre>
      </article>
      <BSpinner v-if="loadingDiff" label="读取差异" />
      <BScrollArea v-else-if="selected && patch" label="文件差异" orientation="both" class="diff-scroll"><div class="diff-content">
        <div class="diff-line diff-columns"><span>原</span><span>当前</span><span /></div>
        <div v-for="row in lines" :key="row.index" class="diff-line" :data-change="row.kind" :data-selected="selectedRows.has(row.index) || undefined" :data-review-referenced="referencedRows.has(row.index) || undefined">
          <BButton v-if="row.oldLine !== null" size="sm" variant="ghost" class="diff-line-number" :data-review-destination="referenceNote?.side === 'old' && referenceRows[0]?.index === row.index ? '' : undefined" :aria-label="`选择原文件第 ${row.oldLine} 行`" :aria-pressed="selection?.side === 'old' && selectedRows.has(row.index)" @click="pick(row, 'old', $event)">{{ row.oldLine }}</BButton><span v-else />
          <BButton v-if="row.newLine !== null" size="sm" variant="ghost" class="diff-line-number" :data-review-destination="referenceNote?.side === 'new' && referenceRows[0]?.index === row.index ? '' : undefined" :aria-label="`选择当前文件第 ${row.newLine} 行`" :aria-pressed="selection?.side === 'new' && selectedRows.has(row.index)" @click="pick(row, 'new', $event)">{{ row.newLine }}</BButton><span v-else />
          <code>{{ row.text || ' ' }}</code>
        </div>
      </div></BScrollArea>
      <div v-if="selection" class="review-comment">
        <div class="review-selection"><span>{{ reviewLocation(selection) }}</span><BButton size="sm" :aria-pressed="extending" @click="extending = !extending">{{ extending ? '点击终点行号' : '选择范围' }}</BButton><BButton size="sm" variant="ghost" @click="clearSelection">取消选择</BButton></div>
        <BTextArea v-model="comment" label="修改建议" :maxlength="4000" :rows="3" />
        <BButton :disabled="!comment.trim() || loading || loadingDiff || notes.length >= 20" @click="addNote">添加批注</BButton>
      </div>
      <CodeReviews v-if="session" :session-id="session.id" :open="open" :available="available" :running="running" :target="sentReviewTarget" :focus-ready="!loading && !loadingDiff" @open-file="emit('openFile', $event)" />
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
