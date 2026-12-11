<script setup lang="ts">
import { computed } from 'vue'
import { BButton, BScrollArea } from '@buddy-ui/vue'
import { Plus } from '@lucide/vue'
import { changeDiffDisplay } from '../change-workspace'
import { diffDisplayRows, type DiffRow, type DiffSelection, type DiffSide } from '../diff-review'

const props = withDefaults(defineProps<{
  rows: DiffRow[]
  label?: string
  selection?: DiffSelection | null
  selectedRows?: ReadonlySet<number>
  referenceRows?: DiffRow[]
  referenceSide?: DiffSide | undefined
  reviewable?: boolean
}>(), { label: '文件差异', reviewable: true, referenceRows: () => [] })
const emit = defineEmits<{ pick: [row: DiffRow, side: DiffSide, event: MouseEvent]; openLine: [line: number] }>()
defineSlots<{ range?(props: { row: DiffRow }): unknown; lineTools?(props: { row: DiffRow }): unknown; comment?(): unknown }>()
const selected = computed(() => props.selectedRows ?? new Set(props.selection?.rows.map(row => row.index)))
const referenced = computed(() => new Set(props.referenceRows.map(row => row.index)))
const commentAt = computed(() => props.selection?.rows.at(-1)?.index)
const shown = computed(() => props.rows.filter(row => row.kind !== 'meta' || !/^(?:diff --git |index |--- |\+\+\+ )/.test(row.text)))
const displayRows = computed(() => {
  const lines = diffDisplayRows(shown.value, changeDiffDisplay.split)
  if (!changeDiffDisplay.hideContext) return lines
  return lines.filter(line => {
    const row = line.cells[0]?.row
    return row?.kind !== 'context' || selected.value.has(row.index) || referenced.value.has(row.index)
  })
})

function openLine(row: DiffRow, event: MouseEvent) {
  if ((event.metaKey || event.ctrlKey) && row.newLine !== null) emit('openLine', row.newLine)
}
</script>

<template>
  <BScrollArea v-if="shown.length" :label="label" orientation="horizontal" class="review-diff-scroll">
    <div class="diff-content review-diff-content" :data-wrap="changeDiffDisplay.wrap || undefined"
      :data-split="changeDiffDisplay.split || undefined" :data-line-selection="$slots.lineTools ? true : undefined">
      <template v-for="line in displayRows" :key="line.key">
        <template v-for="{ row, side } in line.cells" :key="side ?? 'unified'">
          <slot v-if="row?.kind === 'range' && $slots.range" name="range" :row="row" />
          <div v-else-if="row" class="diff-line" :data-diff-side="side ?? undefined" :data-change="row.kind"
            :data-selected="selected.has(row.index) || undefined" :data-review-referenced="referenced.has(row.index) || undefined">
            <slot name="lineTools" :row="row" />
            <template v-if="side !== 'new'">
              <BButton v-if="reviewable && row.oldLine !== null" size="sm" variant="ghost" class="diff-line-number review-line-number"
                :class="{ 'review-line-primary': side === 'old' || row.newLine === null }"
                :data-review-destination="referenceSide === 'old' && referenceRows[0]?.index === row.index ? '' : undefined"
                :aria-label="`选择原文件第 ${row.oldLine} 行`" :aria-pressed="selection?.side === 'old' && selected.has(row.index)" @click="emit('pick', row, 'old', $event)">
                <span>{{ row.oldLine }}</span><Plus aria-hidden="true" />
              </BButton>
              <span v-else class="git-line-number">{{ row.oldLine }}</span>
            </template>
            <template v-if="side !== 'old'">
              <BButton v-if="reviewable && row.newLine !== null" size="sm" variant="ghost" class="diff-line-number review-line-number review-line-primary"
                :data-review-destination="referenceSide === 'new' && referenceRows[0]?.index === row.index ? '' : undefined"
                :aria-label="`选择当前文件第 ${row.newLine} 行`" :aria-pressed="selection?.side === 'new' && selected.has(row.index)" @click="emit('pick', row, 'new', $event)">
                <span>{{ row.newLine }}</span><Plus aria-hidden="true" />
              </BButton>
              <span v-else class="git-line-number">{{ row.newLine }}</span>
            </template>
            <code @click="reviewable && openLine(row, $event)">{{ row.text || ' ' }}</code>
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
.review-diff-content { padding: 0; }
.review-diff-content[data-split] { display: grid; grid-template-columns: repeat(2, 1fr); min-width: 100%; width: max-content; }
.review-diff-content[data-split] > :not([data-diff-side]) { grid-column: 1 / -1; }
.review-diff-content[data-split] .diff-line[data-diff-side] { grid-template-columns: 44px minmax(max-content, 1fr); }
.review-diff-content[data-split][data-line-selection] .diff-line[data-diff-side] { grid-template-columns: 44px 44px minmax(max-content, 1fr); }
.review-diff-content[data-split] [data-diff-side='new'] { border-inline-start: 1px solid var(--au-line); }
.review-diff-content[data-wrap] { width: 100%; min-width: 0; }
.review-diff-content[data-wrap][data-split] { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.review-diff-content[data-wrap] .diff-line { grid-template-columns: 44px 44px minmax(0, 1fr); }
.review-diff-content[data-wrap][data-line-selection] .diff-line { grid-template-columns: 44px 44px 44px minmax(0, 1fr); }
.review-diff-content[data-wrap][data-split] .diff-line[data-diff-side] { grid-template-columns: 44px minmax(0, 1fr); }
.review-diff-content[data-wrap][data-split][data-line-selection] .diff-line[data-diff-side] { grid-template-columns: 44px 44px minmax(0, 1fr); }
.review-diff-content[data-wrap] .diff-line code { white-space: pre-wrap; overflow-wrap: anywhere; min-width: 0; }
.diff-line-empty { background: var(--au-surface-muted); }
.review-diff-content .diff-line { min-height: 24px; }
.review-diff-content .diff-line[data-change="range"] { color: var(--au-text-secondary); background: var(--au-bg); }
.review-line-number { position: relative; }
.review-line-number .lucide { position: absolute; width: 16px; height: 16px; padding: 2px; border-radius: 4px; color: var(--au-accent-text); background: var(--au-selection-surface); opacity: 0; }
.review-line-number:is(:hover, :focus-visible) .lucide,
.diff-line:hover .review-line-primary .lucide { opacity: 1; }
.review-line-number:is(:hover, :focus-visible) > span,
.diff-line:hover .review-line-primary > span { opacity: 0; }
.review-inline-comment { position: sticky; inset-inline-start: 0; box-sizing: border-box; width: 100cqi; background: var(--au-surface); border-block: 1px solid var(--au-line); }
.review-empty-diff { margin: 0; padding: 9px 12px; color: var(--au-text-secondary); font-size: 12px; }
</style>
