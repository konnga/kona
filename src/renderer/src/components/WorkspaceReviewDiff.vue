<script setup lang="ts">
import { computed } from 'vue'
import { BButton, BScrollArea } from '@buddy-ui/vue'
import { Plus } from '@lucide/vue'
import { changeDiffDisplay } from '../change-workspace'
import { buildHunkLabels, diffLineCode, highlightDiffRows } from '../diff-highlight'
import { diffDisplayRows, type DiffRow, type DiffSelection, type DiffSide } from '../diff-review'

const props = withDefaults(defineProps<{
  rows: DiffRow[]
  filePath?: string | undefined
  label?: string
  selection?: DiffSelection | null
  selectedRows?: ReadonlySet<number>
  referenceRows?: DiffRow[]
  referenceSide?: DiffSide | undefined
  reviewable?: boolean
}>(), { label: '文件差异', reviewable: true, referenceRows: () => [] })
const emit = defineEmits<{ pick: [row: DiffRow, side: DiffSide, event: MouseEvent]; openLine: [line: number] }>()
defineSlots<{ range?(props: { row: DiffRow; label?: string; context?: string }): unknown; lineTools?(props: { row: DiffRow }): unknown; comment?(): unknown }>()

const selected = computed(() => props.selectedRows ?? new Set(props.selection?.rows.map(row => row.index)))
const referenced = computed(() => new Set(props.referenceRows.map(row => row.index)))
const commentAt = computed(() => props.selection?.rows.at(-1)?.index)
const shown = computed(() => props.rows.filter(row => row.kind !== 'meta' || !/^(?:diff --git |index |--- |\+\+\+ )/.test(row.text)))
const hunkLabels = computed(() => buildHunkLabels(shown.value))
const segmentsByRow = computed(() => highlightDiffRows(shown.value, props.filePath))

const displayRows = computed(() => {
  const lines = diffDisplayRows(shown.value, changeDiffDisplay.split)
  if (!changeDiffDisplay.hideContext) return lines
  return lines.filter(line => {
    const row = line.cells[0]?.row
    return row?.kind !== 'context' || selected.value.has(row.index) || referenced.value.has(row.index)
  })
})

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

  for (const line of displayRows.value) {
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
        <slot v-if="section.row.kind === 'range' && $slots.range" name="range" :row="section.row"
          :label="hunkLabels.get(section.row.index)?.label" :context="hunkLabels.get(section.row.index)?.context" />
        <div v-else-if="section.row.kind === 'range'" class="diff-hunk-bar" data-change="range">
          <span class="diff-hunk-label">{{ hunkLabels.get(section.row.index)?.label ?? section.row.text }}</span>
          <code v-if="hunkLabels.get(section.row.index)?.context" class="diff-hunk-context">{{ hunkLabels.get(section.row.index)!.context }}</code>
        </div>
        <div v-else class="diff-meta-bar" data-change="meta">{{ section.row.text }}</div>
      </template>

      <div v-else-if="section.type === 'split'" class="diff-split-block">
        <BScrollArea orientation="horizontal" class="diff-split-pane diff-split-old" label="修改前内容">
          <div class="diff-split-rows">
            <template v-for="pair in section.pairs" :key="`old-${pair.key}`">
              <div v-if="pair.old" class="diff-line diff-split-line" data-diff-side="old" :data-change="pair.old.kind"
                :data-selected="selected.has(pair.old.index) || undefined" :data-review-referenced="referenced.has(pair.old.index) || undefined">
                <slot name="lineTools" :row="pair.old" />
                <div class="diff-gutter" :data-change="pair.old.kind">
                  <BButton v-if="reviewable && pair.old.oldLine !== null" size="sm" variant="ghost" class="diff-line-number review-line-number review-line-primary"
                    :data-review-destination="referenceSide === 'old' && referenceRows[0]?.index === pair.old.index ? '' : undefined"
                    :aria-label="`选择原文件第 ${pair.old.oldLine} 行`" :aria-pressed="selection?.side === 'old' && selected.has(pair.old.index)"
                    @click="emit('pick', pair.old, 'old', $event)">
                    <span>{{ pair.old.oldLine }}</span><Plus aria-hidden="true" />
                  </BButton>
                  <span v-else class="diff-line-num-text">{{ pair.old.oldLine }}</span>
                </div>
                <code class="diff-code" @click="reviewable && openLine(pair.old, $event)"><template v-for="(seg, idx) in rowSegments(pair.old)" :key="idx"><mark v-if="seg.changed" class="diff-word" :class="seg.className">{{ seg.text }}</mark><span v-else-if="seg.className" :class="seg.className">{{ seg.text }}</span><template v-else>{{ seg.text }}</template></template></code>
              </div>
              <div v-else class="diff-line diff-split-line diff-line-empty" data-diff-side="old" aria-hidden="true" />
            </template>
          </div>
        </BScrollArea>

        <BScrollArea orientation="horizontal" class="diff-split-pane diff-split-new" label="修改后内容">
          <div class="diff-split-rows">
            <template v-for="pair in section.pairs" :key="`new-${pair.key}`">
              <div v-if="pair.new" class="diff-line diff-split-line" data-diff-side="new" :data-change="pair.new.kind"
                :data-selected="selected.has(pair.new.index) || undefined" :data-review-referenced="referenced.has(pair.new.index) || undefined">
                <slot name="lineTools" :row="pair.new" />
                <div class="diff-gutter" :data-change="pair.new.kind">
                  <BButton v-if="reviewable && pair.new.newLine !== null" size="sm" variant="ghost" class="diff-line-number review-line-number review-line-primary"
                    :data-review-destination="referenceSide === 'new' && referenceRows[0]?.index === pair.new.index ? '' : undefined"
                    :aria-label="`选择当前文件第 ${pair.new.newLine} 行`" :aria-pressed="selection?.side === 'new' && selected.has(pair.new.index)"
                    @click="emit('pick', pair.new, 'new', $event)">
                    <span>{{ pair.new.newLine }}</span><Plus aria-hidden="true" />
                  </BButton>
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
  </div>

  <BScrollArea v-else-if="shown.length" :label="label" orientation="horizontal" class="review-diff-scroll">
    <div class="diff-content review-diff-content" :data-wrap="changeDiffDisplay.wrap || undefined"
      :data-split="changeDiffDisplay.split || undefined" :data-line-selection="$slots.lineTools ? true : undefined">
      <template v-for="line in displayRows" :key="line.key">
        <template v-for="{ row, side } in line.cells" :key="side ?? 'unified'">
          <slot v-if="row?.kind === 'range' && $slots.range" name="range" :row="row"
            :label="hunkLabels.get(row.index)?.label" :context="hunkLabels.get(row.index)?.context" />
          <div v-else-if="row?.kind === 'range'" class="diff-hunk-bar" data-change="range">
            <span class="diff-hunk-label">{{ hunkLabels.get(row.index)?.label ?? row.text }}</span>
            <code v-if="hunkLabels.get(row.index)?.context" class="diff-hunk-context">{{ hunkLabels.get(row.index)!.context }}</code>
          </div>
          <div v-else-if="row?.kind === 'meta'" class="diff-meta-bar" data-change="meta">{{ row.text }}</div>
          <div v-else-if="row" class="diff-line" :data-diff-side="side ?? undefined" :data-change="row.kind"
            :data-selected="selected.has(row.index) || undefined" :data-review-referenced="referenced.has(row.index) || undefined">
            <slot name="lineTools" :row="row" />
            <div class="diff-gutter" :data-change="row.kind">
              <BButton v-if="reviewable && gutterNumber(row, side) !== null" size="sm" variant="ghost" class="diff-line-number review-line-number review-line-primary"
                :data-review-destination="referenceRows[0]?.index === row.index && (!side || referenceSide === side) ? '' : undefined"
                :aria-label="`选择${gutterSide(row, side) === 'old' ? '原文件' : '当前文件'}第 ${gutterNumber(row, side)} 行`"
                :aria-pressed="selection?.side === gutterSide(row, side) && selected.has(row.index)"
                @click="emit('pick', row, gutterSide(row, side), $event)">
                <span>{{ gutterNumber(row, side) }}</span><Plus aria-hidden="true" />
              </BButton>
              <span v-else class="diff-line-num-text">{{ gutterNumber(row, side) }}</span>
            </div>
            <code class="diff-code" @click="reviewable && openLine(row, $event)"><template v-for="(seg, idx) in rowSegments(row)" :key="idx"><mark v-if="seg.changed" class="diff-word" :class="seg.className">{{ seg.text }}</mark><span v-else-if="seg.className" :class="seg.className">{{ seg.text }}</span><template v-else>{{ seg.text }}</template></template></code>
          </div>
          <div v-else class="diff-line diff-line-empty" :data-diff-side="side ?? undefined" aria-hidden="true" />
        </template>
        <div v-if="commentAt !== undefined && line.cells.some(cell => cell.row?.index === commentAt)" class="review-inline-comment"><slot name="comment" /></div>
      </template>
    </div>
  </BScrollArea>

  <p v-else class="review-empty-diff">没有可显示的文本差异。</p>
</template>

<style scoped>
.review-diff-scroll { container-type: inline-size; min-width: 0; }
.review-diff-content { padding: 0; min-width: 100%; }
.review-diff-split-root { container-type: inline-size; min-width: 0; width: 100%; }

/* Split independent dual-pane (Codex Desktop style) */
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
.diff-gutter[data-change='add'] {
  background: var(--diff-add-gutter);
  color: var(--diff-add-num);
  box-shadow: inset 3px 0 0 var(--diff-add-bar);
  border-inline-end-color: color-mix(in srgb, var(--diff-add-bar) 22%, transparent);
}
.diff-gutter[data-change='remove'] {
  background: var(--diff-remove-gutter);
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

/* Empty split cell diagonal hatch (Codex Desktop style) */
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
  position: relative;
  box-sizing: border-box;
  min-width: 0;
  width: 100%;
  height: 24px;
  min-height: 24px;
  justify-content: flex-end;
  padding: 0;
  color: inherit;
}
.review-line-number .lucide {
  position: absolute;
  inset-inline-end: 2px;
  width: 18px;
  height: 18px;
  padding: 3px;
  border-radius: 5px;
  color: var(--au-surface);
  background: var(--au-text);
  opacity: 0;
  transition: opacity 110ms ease;
}
.review-line-number:is(:hover, :focus-visible) .lucide,
.diff-line:hover .review-line-primary .lucide { opacity: 1; }
.review-line-number:is(:hover, :focus-visible) > span,
.diff-line:hover .review-line-primary > span { opacity: 0; }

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
