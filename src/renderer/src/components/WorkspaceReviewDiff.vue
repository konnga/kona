<script setup lang="ts">
import { computed } from 'vue'
import { BButton, BScrollArea } from '@buddy-ui/vue'
import { Plus } from '@lucide/vue'
import type { DiffRow, DiffSelection, DiffSide } from '../diff-review'

const props = defineProps<{ rows: DiffRow[]; selection: DiffSelection | null; referenceRows: DiffRow[]; referenceSide?: DiffSide | undefined }>()
const emit = defineEmits<{ pick: [row: DiffRow, side: DiffSide, event: MouseEvent]; openLine: [line: number] }>()
const shown = computed(() => props.rows.filter(row => row.kind !== 'meta' || !/^(?:diff --git |index |--- |\+\+\+ )/.test(row.text)))
const selected = computed(() => new Set(props.selection?.rows.map(row => row.index)))
const referenced = computed(() => new Set(props.referenceRows.map(row => row.index)))
const commentAt = computed(() => props.selection?.rows.at(-1)?.index)

function openLine(row: DiffRow, event: MouseEvent) {
  if ((event.metaKey || event.ctrlKey) && row.newLine !== null) emit('openLine', row.newLine)
}
</script>

<template>
  <BScrollArea v-if="shown.length" label="文件差异" orientation="horizontal" class="review-diff-scroll">
    <div class="diff-content review-diff-content">
      <template v-for="row in shown" :key="row.index">
        <div class="diff-line" :data-change="row.kind" :data-selected="selected.has(row.index) || undefined" :data-review-referenced="referenced.has(row.index) || undefined">
          <BButton v-if="row.oldLine !== null" size="sm" variant="ghost" class="diff-line-number review-line-number"
            :class="{ 'review-line-primary': row.newLine === null }"
            :data-review-destination="referenceSide === 'old' && referenceRows[0]?.index === row.index ? '' : undefined"
            :aria-label="`选择原文件第 ${row.oldLine} 行`" :aria-pressed="selection?.side === 'old' && selected.has(row.index)" @click="emit('pick', row, 'old', $event)">
            <span>{{ row.oldLine }}</span><Plus aria-hidden="true" />
          </BButton>
          <span v-else />
          <BButton v-if="row.newLine !== null" size="sm" variant="ghost" class="diff-line-number review-line-number review-line-primary"
            :data-review-destination="referenceSide === 'new' && referenceRows[0]?.index === row.index ? '' : undefined"
            :aria-label="`选择当前文件第 ${row.newLine} 行`" :aria-pressed="selection?.side === 'new' && selected.has(row.index)" @click="emit('pick', row, 'new', $event)">
            <span>{{ row.newLine }}</span><Plus aria-hidden="true" />
          </BButton>
          <span v-else />
          <code @click="openLine(row, $event)">{{ row.text || ' ' }}</code>
        </div>
        <div v-if="row.index === commentAt" class="review-inline-comment"><slot name="comment" /></div>
      </template>
    </div>
  </BScrollArea>
  <p v-else class="review-empty-diff">没有可显示的文本差异。</p>
</template>

<style scoped>
.review-diff-scroll { container-type: inline-size; min-width: 0; }
.review-diff-content { padding: 0; }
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
