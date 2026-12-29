<script setup lang="ts">
import { t } from '../i18n'
import { computed, onUnmounted, ref, watch } from 'vue'
import { BScrollArea } from '@buddy-ui/vue'
import { ChevronsUpDown } from '@lucide/vue'
import { changeDiffDisplay } from '../change-workspace'
import { buildHunkLabels, diffLineCode, ensureDiffLanguage, highlightDiffRows } from '@kona/editor/diff-highlight'
import { diffDisplayRows, type DiffRow, type DiffSelection, type DiffSide } from '../diff-review'

const props = withDefaults(defineProps<{
  rows: DiffRow[]
  filePath?: string | undefined
  label?: string
  selection?: DiffSelection | null
  selectedRows?: ReadonlySet<number>
  referenceRows?: DiffRow[]
  referenceSide?: DiffSide | undefined
  dragging?: boolean
  reviewable?: boolean
  hideHunkHeaders?: boolean
  loadContext?: (() => Promise<string[] | null>) | undefined
}>(), { label: t('文件差异'), reviewable: true, referenceRows: () => [] })
const emit = defineEmits<{ pick: [row: DiffRow, side: DiffSide, event: MouseEvent]; openLine: [line: number] }>()
defineSlots<{
  lineTools?(props: { row: DiffRow }): unknown
  comment?(): unknown
}>()

const INITIAL_VISIBLE_ROWS = 300
const VISIBLE_ROW_STEP = 300
const cachedLines = ref<string[] | null>(null)
const loadingHunk = ref<number | null>(null)
const contextUnavailable = ref(false)
const expandedGaps = ref<Record<number, number>>({})
const visibleRowLimit = ref(INITIAL_VISIBLE_ROWS)
const languageTick = ref(0)
let contextGeneration = 0, languageGeneration = 0

watch([() => props.rows, () => props.filePath], () => {
  contextGeneration++
  cachedLines.value = null
  loadingHunk.value = null
  contextUnavailable.value = false
  expandedGaps.value = {}
  visibleRowLimit.value = INITIAL_VISIBLE_ROWS
})
watch(() => [props.filePath, props.rows] as const, ([filePath, rows]) => {
  const seq = ++languageGeneration
  void ensureDiffLanguage(filePath, rows).then(loaded => {
    if (loaded && seq === languageGeneration) languageTick.value++
  })
}, { immediate: true })
onUnmounted(() => { languageGeneration++ })

const reviewRows = computed(() => new Set(props.selection?.rows.map(row => row.index)))
const selected = computed(() => new Set([...(props.selectedRows ?? []), ...reviewRows.value]))
function isHighlighted(row: DiffRow, side: DiffSide | null) {
  return props.selectedRows?.has(row.index) || (reviewRows.value.has(row.index) && (!side || side === props.selection?.side))
}
const referenced = computed(() => new Set(props.referenceRows.map(row => row.index)))
const commentAt = computed(() => props.dragging ? undefined : props.selection?.rows.at(-1)?.index)
const shown = computed(() => props.rows.filter(row => row.kind !== 'meta' || !/^(?:diff --git |index |--- |\+\+\+ )/.test(row.text)))
const hunkLabels = computed(() => buildHunkLabels(shown.value, props.filePath))

const expandedRows = computed<DiffRow[]>(() => {
  const lines = cachedLines.value
  const expanded = expandedGaps.value
  if (!lines || !Object.keys(expanded).length) return shown.value

  const out: DiffRow[] = []
  for (const row of shown.value) {
    if (row.kind !== 'range') {
      out.push(row)
      continue
    }
    const info = hunkLabels.value.get(row.index)
    const gap = info?.gap
    const count = gap ? Math.min(gap.count, expanded[row.index] ?? 0) : 0
    const remaining = gap ? Math.max(0, gap.count - count) : 0
    if (!gap || remaining > 0) {
      out.push(row)
    }
    if (gap && count > 0) {
      const startOffset = gap.count - count
      for (let offset = startOffset; offset < gap.count; offset++) {
        const lineNoNew = gap.newStart + offset
        const lineNoOld = gap.oldStart + offset
        const text = lines[lineNoNew - 1]
        if (text === undefined) continue
        out.push({
          index: -(row.index * 100000 + offset + 1),
          text: ' ' + text,
          kind: 'context',
          hunk: -1,
          oldLine: lineNoOld,
          newLine: lineNoNew,
        })
      }
    }
  }
  return out
})

const segmentsByRow = computed(() => {
  void languageTick.value
  return highlightDiffRows(expandedRows.value, props.filePath)
})

const displayRows = computed(() => {
  const lines = diffDisplayRows(expandedRows.value, changeDiffDisplay.split)
  if (!props.hideHunkHeaders && !changeDiffDisplay.hideContext) return lines
  return lines.filter(line => {
    const row = line.cells[0]?.row
    if (row?.kind === 'range') return !props.hideHunkHeaders
    return !changeDiffDisplay.hideContext || row?.kind !== 'context' || row.index < 0 || selected.value.has(row.index) || referenced.value.has(row.index)
  })
})

const effectiveRowLimit = computed(() => {
  const rows = displayRows.value
  let limit = visibleRowLimit.value
  if (limit >= rows.length) return rows.length
  const needIndex = (index: number | undefined) => {
    if (index === undefined) return
    const pos = rows.findIndex(line => line.cells.some(cell => cell.row?.index === index))
    if (pos >= limit) limit = pos + 40
  }
  needIndex(commentAt.value)
  for (const idx of selected.value) needIndex(idx)
  for (const idx of referenced.value) needIndex(idx)
  return Math.min(rows.length, limit)
})

const visibleDisplayRows = computed(() => {
  const rows = displayRows.value
  return effectiveRowLimit.value >= rows.length ? rows : rows.slice(0, effectiveRowLimit.value)
})

const hiddenDisplayRowCount = computed(() => Math.max(0, displayRows.value.length - visibleDisplayRows.value.length))

function showMoreRows(all = false) {
  visibleRowLimit.value = all ? displayRows.value.length : visibleRowLimit.value + VISIBLE_ROW_STEP
}

function hunkState(rowIndex: number) {
  const info = hunkLabels.value.get(rowIndex)
  const gap = info?.gap ?? null
  const expanded = gap ? Math.min(gap.count, expandedGaps.value[rowIndex] ?? 0) : 0
  const remaining = gap ? Math.max(0, gap.count - expanded) : 0
  const canExpand = remaining > 0 && !!props.loadContext && !contextUnavailable.value
  const label = gap
    ? remaining > 0
      ? t('{0} 行未改动', { 0: remaining })
      : info?.context || (gap.isStart ? t('文件开头') : t('已展开'))
    : info?.label ?? ''
  return {
    label,
    context: remaining > 0 ? info?.context ?? '' : '',
    remaining,
    canExpand,
    loading: loadingHunk.value === rowIndex,
  }
}

async function expandGap(rowIndex: number, expandAll = false) {
  const gap = hunkLabels.value.get(rowIndex)?.gap
  if (!gap || !props.loadContext || contextUnavailable.value || loadingHunk.value !== null) return
  if (cachedLines.value === null) {
    const gen = contextGeneration
    loadingHunk.value = rowIndex
    try {
      const loaded = await props.loadContext()
      if (gen !== contextGeneration) return
      if (!loaded) {
        contextUnavailable.value = true
        return
      }
      cachedLines.value = loaded
    } catch {
      if (gen === contextGeneration) contextUnavailable.value = true
      return
    } finally {
      if (gen === contextGeneration) loadingHunk.value = null
    }
  }
  if (!cachedLines.value || cachedLines.value.length < gap.newStart + gap.count - 1) {
    contextUnavailable.value = true
    return
  }
  const current = expandedGaps.value[rowIndex] ?? 0
  const remaining = Math.max(0, gap.count - current)
  if (remaining <= 0) return
  const next = expandAll || remaining <= 40 ? gap.count : Math.min(gap.count, current + 20)
  expandedGaps.value = { ...expandedGaps.value, [rowIndex]: next }
}

const splitIndependent = computed(() => changeDiffDisplay.split && !changeDiffDisplay.wrap)

type SplitPair = { key: number; old: DiffRow | undefined; new: DiffRow | undefined }
type SplitSection =
  | { type: 'full'; key: string; row: DiffRow }
  | { type: 'split'; key: string; pairs: SplitPair[] }
  | { type: 'comment'; key: string }

const splitSections = computed<SplitSection[]>(() => {
  if (!splitIndependent.value) return []
  const sections: SplitSection[] = []
  let pairs: SplitPair[] = []
  const flush = () => {
    if (!pairs.length) return
    sections.push({ type: 'split', key: `s-${pairs[0]!.key}`, pairs })
    pairs = []
  }

  for (const line of visibleDisplayRows.value) {
    if (line.cells.length === 1 && line.cells[0]?.side === null && line.cells[0].row) {
      flush()
      sections.push({ type: 'full', key: `f-${line.key}`, row: line.cells[0].row })
      continue
    }
    const oldRow = line.cells[0]?.row
    const newRow = line.cells[1]?.row
    pairs.push({ key: line.key, old: oldRow, new: newRow })
    if (commentAt.value !== undefined && (oldRow?.index === commentAt.value || newRow?.index === commentAt.value)) {
      flush()
      sections.push({ type: 'comment', key: `c-${line.key}` })
    }
  }
  flush()
  return sections
})

function openLine(row: DiffRow, event: MouseEvent) {
  if ((event.metaKey || event.ctrlKey) && row.newLine !== null) emit('openLine', row.newLine)
}

function rowSegments(row: DiffRow) {
  return segmentsByRow.value.get(row.index) ?? [{ text: diffLineCode(row) || ' ' }]
}

function gutterSide(row: DiffRow, side: DiffSide | null): DiffSide {
  if (side) return side
  return row.kind === 'remove' || row.newLine === null ? 'old' : 'new'
}

function gutterNumber(row: DiffRow, side: DiffSide | null): number | null {
  return gutterSide(row, side) === 'old' ? row.oldLine : row.newLine
}
</script>

<template>
  <div v-if="shown.length && splitIndependent" class="diff-content review-diff-content review-diff-split-root"
    :data-line-selection="$slots.lineTools ? true : undefined" :aria-label="label">
    <template v-for="section in splitSections" :key="section.key">
      <template v-if="section.type === 'full'">
        <div v-if="section.row.kind === 'range'" class="diff-hunk-bar"
          :data-expandable="hunkState(section.row.index).canExpand || undefined" data-change="range">
          <button v-if="hunkState(section.row.index).canExpand" type="button" class="diff-hunk-trigger"
            :disabled="hunkState(section.row.index).loading" :aria-label="t('展开 {0}', { 0: hunkState(section.row.index).label })"
            @click="expandGap(section.row.index, false)">
            <ChevronsUpDown class="diff-hunk-icon" aria-hidden="true" />
            <span class="diff-hunk-label">{{ hunkState(section.row.index).loading ? t('正在加载…') : hunkState(section.row.index).label }}</span>
            <code v-if="hunkState(section.row.index).context" class="diff-hunk-context">{{ hunkState(section.row.index).context }}</code>
          </button>
          <template v-else>
            <span class="diff-hunk-label">{{ hunkState(section.row.index).label || section.row.text }}</span>
            <code v-if="hunkState(section.row.index).context" class="diff-hunk-context">{{ hunkState(section.row.index).context }}</code>
          </template>
          <button v-if="hunkState(section.row.index).canExpand && hunkState(section.row.index).remaining > 40" type="button"
            class="diff-hunk-all" :disabled="hunkState(section.row.index).loading"
            @click="expandGap(section.row.index, true)">{{ t('展开全部') }}</button>
        </div>
        <div v-else class="diff-meta-bar" data-change="meta">{{ section.row.text }}</div>
      </template>

      <div v-else-if="section.type === 'split'" class="diff-split-block">
        <BScrollArea orientation="horizontal" class="diff-split-pane diff-split-old" :label="t('修改前内容')">
          <div class="diff-split-rows">
            <template v-for="pair in section.pairs" :key="`old-${pair.key}`">
              <div v-if="pair.old" class="diff-line diff-split-line" data-diff-side="old" :data-change="pair.old.kind"
                :data-selected="isHighlighted(pair.old, 'old') || undefined" :data-review-referenced="referenced.has(pair.old.index) || undefined">
                <slot name="lineTools" :row="pair.old" />
                <div class="diff-gutter" :data-change="pair.old.kind">
                  <button v-if="reviewable && pair.old.hunk >= 0 && pair.old.oldLine !== null" type="button" :aria-description="t('点击添加批注，拖动选择多行')" class="diff-line-number review-line-number review-line-primary"
                    :data-review-index="pair.old.index" data-review-side="old"
                    :data-review-destination="referenceSide === 'old' && referenceRows[0]?.index === pair.old.index ? '' : undefined"
                    :aria-label="t('选择原文件第 {0} 行', { 0: pair.old.oldLine })" :aria-pressed="selection?.side === 'old' && reviewRows.has(pair.old.index)"
                    @click="emit('pick', pair.old, 'old', $event)">
                    <span>{{ pair.old.oldLine }}</span><span class="diff-plus-icon" aria-hidden="true">+</span>
                  </button>
                  <span v-else class="diff-line-num-text">{{ pair.old.oldLine }}</span>
                </div>
                <code class="diff-code" @click="reviewable && openLine(pair.old, $event)"><template v-for="(seg, idx) in rowSegments(pair.old)" :key="idx"><mark v-if="seg.changed" class="diff-word" :class="seg.className">{{ seg.text }}</mark><span v-else-if="seg.className" :class="seg.className">{{ seg.text }}</span><template v-else>{{ seg.text }}</template></template></code>
              </div>
              <div v-else class="diff-line diff-split-line diff-line-empty" data-diff-side="old" aria-hidden="true" />
            </template>
          </div>
        </BScrollArea>

        <BScrollArea orientation="horizontal" class="diff-split-pane diff-split-new" :label="t('修改后内容')">
          <div class="diff-split-rows">
            <template v-for="pair in section.pairs" :key="`new-${pair.key}`">
              <div v-if="pair.new" class="diff-line diff-split-line" data-diff-side="new" :data-change="pair.new.kind"
                :data-selected="isHighlighted(pair.new, 'new') || undefined" :data-review-referenced="referenced.has(pair.new.index) || undefined">
                <slot name="lineTools" :row="pair.new" />
                <div class="diff-gutter" :data-change="pair.new.kind">
                  <button v-if="reviewable && pair.new.hunk >= 0 && pair.new.newLine !== null" type="button" :aria-description="t('点击添加批注，拖动选择多行')" class="diff-line-number review-line-number review-line-primary"
                    :data-review-index="pair.new.index" data-review-side="new"
                    :data-review-destination="referenceSide === 'new' && referenceRows[0]?.index === pair.new.index ? '' : undefined"
                    :aria-label="t('选择当前文件第 {0} 行', { 0: pair.new.newLine })" :aria-pressed="selection?.side === 'new' && reviewRows.has(pair.new.index)"
                    @click="emit('pick', pair.new, 'new', $event)">
                    <span>{{ pair.new.newLine }}</span><span class="diff-plus-icon" aria-hidden="true">+</span>
                  </button>
                  <span v-else class="diff-line-num-text">{{ pair.new.newLine }}</span>
                </div>
                <code class="diff-code" @click="reviewable && openLine(pair.new, $event)"><template v-for="(seg, idx) in rowSegments(pair.new)" :key="idx"><mark v-if="seg.changed" class="diff-word" :class="seg.className">{{ seg.text }}</mark><span v-else-if="seg.className" :class="seg.className">{{ seg.text }}</span><template v-else>{{ seg.text }}</template></template></code>
              </div>
              <div v-else class="diff-line diff-split-line diff-line-empty" data-diff-side="new" aria-hidden="true" />
            </template>
          </div>
        </BScrollArea>
      </div>

      <div v-else class="review-inline-comment review-inline-comment-split"><slot name="comment" /></div>
    </template>
    <div v-if="hiddenDisplayRowCount > 0" class="diff-hunk-bar" data-expandable data-change="range">
      <button type="button" class="diff-hunk-trigger" @click="showMoreRows(false)">
        <ChevronsUpDown class="diff-hunk-icon" aria-hidden="true" />
        <span class="diff-hunk-label">{{ t('展开更多差异（剩余 {0} 行）', { 0: hiddenDisplayRowCount }) }}</span>
      </button>
      <button type="button" class="diff-hunk-all" @click="showMoreRows(true)">{{ t('展开全部') }}</button>
    </div>
  </div>

  <BScrollArea v-else-if="shown.length" :label="label" orientation="horizontal" class="review-diff-scroll">
    <div class="diff-content review-diff-content" :data-wrap="changeDiffDisplay.wrap || undefined"
      :data-split="changeDiffDisplay.split || undefined" :data-line-selection="$slots.lineTools ? true : undefined">
      <template v-for="line in visibleDisplayRows" :key="line.key">
        <template v-for="{ row, side } in line.cells" :key="side ?? 'unified'">
          <div v-if="row?.kind === 'range'" class="diff-hunk-bar"
            :data-expandable="hunkState(row.index).canExpand || undefined" data-change="range">
            <button v-if="hunkState(row.index).canExpand" type="button" class="diff-hunk-trigger"
              :disabled="hunkState(row.index).loading" :aria-label="t('展开 {0}', { 0: hunkState(row.index).label })"
              @click="expandGap(row.index, false)">
              <ChevronsUpDown class="diff-hunk-icon" aria-hidden="true" />
              <span class="diff-hunk-label">{{ hunkState(row.index).loading ? t('正在加载…') : hunkState(row.index).label }}</span>
              <code v-if="hunkState(row.index).context" class="diff-hunk-context">{{ hunkState(row.index).context }}</code>
            </button>
            <template v-else>
              <span class="diff-hunk-label">{{ hunkState(row.index).label || row.text }}</span>
              <code v-if="hunkState(row.index).context" class="diff-hunk-context">{{ hunkState(row.index).context }}</code>
            </template>
            <button v-if="hunkState(row.index).canExpand && hunkState(row.index).remaining > 40" type="button"
              class="diff-hunk-all" :disabled="hunkState(row.index).loading"
              @click="expandGap(row.index, true)">{{ t('展开全部') }}</button>
          </div>
          <div v-else-if="row?.kind === 'meta'" class="diff-meta-bar" data-change="meta">{{ row.text }}</div>
          <div v-else-if="row" class="diff-line" :data-diff-side="side ?? undefined" :data-change="row.kind"
            :data-selected="isHighlighted(row, side) || undefined" :data-review-referenced="referenced.has(row.index) || undefined">
            <slot name="lineTools" :row="row" />
            <div class="diff-gutter" :data-change="row.kind">
              <button v-if="reviewable && row.hunk >= 0 && gutterNumber(row, side) !== null" type="button" :aria-description="t('点击添加批注，拖动选择多行')" class="diff-line-number review-line-number review-line-primary"
                :data-review-index="row.index" :data-review-side="gutterSide(row, side)"
                :data-review-destination="referenceRows[0]?.index === row.index && (!side || referenceSide === side) ? '' : undefined"
                :aria-label="t('选择{0}第 {1} 行', { 0: gutterSide(row, side) === 'old' ? t('原文件') : t('当前文件'), 1: gutterNumber(row, side) })"
                :aria-pressed="selection?.side === gutterSide(row, side) && reviewRows.has(row.index)"
                @click="emit('pick', row, gutterSide(row, side), $event)">
                <span>{{ gutterNumber(row, side) }}</span><span class="diff-plus-icon" aria-hidden="true">+</span>
              </button>
              <span v-else class="diff-line-num-text">{{ gutterNumber(row, side) }}</span>
            </div>
            <code class="diff-code" @click="reviewable && openLine(row, $event)"><template v-for="(seg, idx) in rowSegments(row)" :key="idx"><mark v-if="seg.changed" class="diff-word" :class="seg.className">{{ seg.text }}</mark><span v-else-if="seg.className" :class="seg.className">{{ seg.text }}</span><template v-else>{{ seg.text }}</template></template></code>
          </div>
          <div v-else class="diff-line diff-line-empty" :data-diff-side="side ?? undefined" aria-hidden="true" />
        </template>
        <div v-if="commentAt !== undefined && line.cells.some(cell => cell.row?.index === commentAt)" class="review-inline-comment"><slot name="comment" /></div>
      </template>
      <div v-if="hiddenDisplayRowCount > 0" class="diff-hunk-bar" data-expandable data-change="range">
        <button type="button" class="diff-hunk-trigger" @click="showMoreRows(false)">
          <ChevronsUpDown class="diff-hunk-icon" aria-hidden="true" />
          <span class="diff-hunk-label">{{ t('展开更多差异（剩余 {0} 行）', { 0: hiddenDisplayRowCount }) }}</span>
        </button>
        <button type="button" class="diff-hunk-all" @click="showMoreRows(true)">{{ t('展开全部') }}</button>
      </div>
    </div>
  </BScrollArea>

  <p v-else class="review-empty-diff">{{ t('没有可显示的文本差异。') }}</p>
</template>

<style scoped>
.review-diff-scroll { container-type: inline-size; min-width: 0; }
.review-diff-content { padding: 0; min-width: 100%; }
.review-diff-split-root { container-type: inline-size; min-width: 0; width: 100%; }

/* Split independent dual-pane */
.diff-split-block {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  min-width: 0;
  width: 100%;
}
.diff-split-pane {
  min-width: 0;
  width: 100%;
}
.diff-split-new {
  border-inline-start: 1px solid var(--au-line);
}
.diff-split-pane :deep(.au-scroll-area-content) {
  min-width: 100%;
  width: max-content;
  min-height: 0;
}
.diff-split-rows {
  display: flex;
  flex-direction: column;
  min-width: 100%;
  width: max-content;
}
.diff-split-line {
  height: 24px;
  min-height: 24px;
  grid-template-columns: 48px minmax(max-content, 1fr);
}
.review-diff-split-root[data-line-selection] .diff-split-line {
  grid-template-columns: 36px 48px minmax(max-content, 1fr);
}

/* Unified & Split-Wrap modes */
.review-diff-content:not(.review-diff-split-root) {
  width: max-content;
  min-width: 100%;
}
.review-diff-content[data-split] {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  width: 100%;
  min-width: 0;
}
.review-diff-content[data-split] > :not([data-diff-side]) { grid-column: 1 / -1; }
.review-diff-content[data-split] [data-diff-side='new'] { border-inline-start: 1px solid var(--au-line); }
.review-diff-content[data-wrap] { width: 100%; min-width: 0; }
.review-diff-content .diff-line {
  display: grid;
  grid-template-columns: 48px minmax(max-content, 1fr);
  align-items: stretch;
  min-height: 24px;
}
.review-diff-content[data-line-selection] .diff-line {
  grid-template-columns: 36px 48px minmax(max-content, 1fr);
}
.review-diff-content[data-wrap] .diff-line {
  grid-template-columns: 48px minmax(0, 1fr);
}
.review-diff-content[data-wrap][data-line-selection] .diff-line {
  grid-template-columns: 36px 48px minmax(0, 1fr);
}
.review-diff-content[data-wrap][data-split] .diff-line[data-diff-side] {
  grid-template-columns: 48px minmax(0, 1fr);
}
.review-diff-content[data-wrap][data-split][data-line-selection] .diff-line[data-diff-side] {
  grid-template-columns: 36px 48px minmax(0, 1fr);
}
.review-diff-content[data-wrap] .diff-code {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  min-width: 0;
}

/* Hunk & Meta separator bars */
.diff-hunk-bar,
.diff-meta-bar {
  position: sticky;
  inset-inline-start: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 28px;
  padding: 4px 12px;
  background: var(--diff-hunk-bg);
  color: var(--au-text-secondary);
  font: 12px/1.4 var(--au-font);
  border-block: 1px solid color-mix(in srgb, var(--au-line) 70%, transparent);
  box-sizing: border-box;
  width: 100cqi;
}
.diff-hunk-bar:first-child { border-top: 0; }
.diff-hunk-bar[data-expandable] { padding: 0; gap: 0; }
.diff-hunk-trigger {
  flex: 1;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 28px;
  padding: 4px 12px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 120ms ease, color 120ms ease;
}
.diff-hunk-trigger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--au-accent) 8%, transparent);
  color: var(--au-accent-text, var(--au-accent));
}
.diff-hunk-trigger:hover:not(:disabled) .diff-hunk-icon { color: var(--au-accent-text, var(--au-accent)); }
.diff-hunk-trigger:focus-visible { outline: 2px solid var(--au-focus); outline-offset: -2px; }
.diff-hunk-trigger:disabled { cursor: wait; opacity: 0.7; }
.diff-hunk-icon { flex: none; width: 13px; height: 13px; color: var(--au-text-tertiary); }
.diff-hunk-all {
  flex: none;
  align-self: stretch;
  padding: 0 10px;
  border: 0;
  border-inline-start: 1px solid color-mix(in srgb, var(--au-line) 65%, transparent);
  background: transparent;
  color: var(--au-text-secondary);
  font: 11.5px/1.4 var(--au-font);
  cursor: pointer;
  transition: background 120ms ease, color 120ms ease;
}
.diff-hunk-all:hover:not(:disabled) {
  background: color-mix(in srgb, var(--au-accent) 8%, transparent);
  color: var(--au-accent-text, var(--au-accent));
}
.diff-hunk-all:focus-visible { outline: 2px solid var(--au-focus); outline-offset: -2px; }
.diff-hunk-label { flex: none; font-weight: 500; }
.diff-hunk-context {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font: 12px/1.4 var(--au-font-mono);
  color: var(--au-text-tertiary);
}

/* Gutter & Line Numbers */
.diff-gutter {
  display: flex;
  align-items: flex-start;
  justify-content: flex-end;
  box-sizing: border-box;
  padding-inline: 6px 10px;
  user-select: none;
  font-variant-numeric: tabular-nums;
  color: var(--au-text-tertiary);
  background: var(--diff-gutter-bg);
  border-inline-end: 1px solid color-mix(in srgb, var(--au-line) 55%, transparent);
}
.review-diff-content[data-line-selection]:not([data-wrap]) .diff-gutter {
  position: sticky;
  inset-inline-start: 36px;
  background-image: linear-gradient(var(--diff-gutter-bg), var(--diff-gutter-bg));
  background-color: var(--au-surface);
}
.diff-gutter[data-change='add'] {
  --diff-gutter-bg: var(--diff-add-gutter);
  color: var(--diff-add-num);
  box-shadow: inset 3px 0 0 var(--diff-add-bar);
  border-inline-end-color: color-mix(in srgb, var(--diff-add-bar) 22%, transparent);
}
.diff-gutter[data-change='remove'] {
  --diff-gutter-bg: var(--diff-remove-gutter);
  color: var(--diff-remove-num);
  box-shadow: inset 3px 0 0 var(--diff-remove-bar);
  border-inline-end-color: color-mix(in srgb, var(--diff-remove-bar) 22%, transparent);
}
.diff-line-num-text {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  box-sizing: border-box;
  width: 100%;
  height: 24px;
  line-height: 24px;
  padding: 0;
  font: inherit;
  color: inherit;
  font-variant-numeric: tabular-nums;
}

/* Code column */
.diff-code {
  display: block;
  padding: 2px 12px;
  white-space: pre;
  font: inherit;
  line-height: 20px;
  color: var(--au-text);
  tab-size: 2;
  user-select: text;
}
.diff-split-line .diff-code {
  padding-block: 0;
  line-height: 24px;
}

/* Empty split cell diagonal hatch */
.diff-line-empty {
  background-color: var(--diff-empty-bg);
  background-image: repeating-linear-gradient(
    -45deg,
    transparent 0 4px,
    var(--diff-hatch) 4px 5.5px
  );
}

/* Line review hover + button */
.review-line-number {
  touch-action: none;
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  box-sizing: border-box;
  min-width: 0;
  width: 100%;
  height: 24px;
  min-height: 24px;
  padding: 0;
  border: 0;
  background: transparent;
  font: inherit;
  color: inherit;
  cursor: pointer;
}
.review-line-number:focus-visible {
  outline: 2px solid var(--au-focus);
  outline-offset: -2px;
  border-radius: 4px;
}
.review-line-number .diff-plus-icon {
  position: absolute;
  inset-inline-end: 2px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 5px;
  font: 600 13px/1 var(--au-font);
  color: var(--au-surface);
  background: var(--au-text);
  opacity: 0;
  transition: opacity 110ms ease;
}
.review-line-number:is(:hover, :focus-visible) .diff-plus-icon,
.diff-line:hover .review-line-primary .diff-plus-icon { opacity: 1; }
.review-line-number:is(:hover, :focus-visible) > span:first-child,
.diff-line:hover .review-line-primary > span:first-child { opacity: 0; }

.review-inline-comment {
  position: sticky;
  inset-inline-start: 0;
  box-sizing: border-box;
  width: 100cqi;
  background: var(--au-surface);
  border-block: 1px solid var(--au-line);
}
.review-inline-comment-split { width: 100%; }
.review-empty-diff { margin: 0; padding: 12px 14px; color: var(--au-text-secondary); font-size: 12px; }
</style>
