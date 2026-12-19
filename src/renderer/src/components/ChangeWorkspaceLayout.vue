<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import { BSelectButton, BSplitView } from '@buddy-ui/vue'
import { ChevronsDownUp, ChevronsUpDown, Columns2, FileSearch, Folders, RefreshCw, TextWrap } from '@lucide/vue'
import { computed, nextTick, ref } from 'vue'
import type { GitLineTotals } from '../../../shared/git'
import { changeDiffDisplay, changeScopeOptions, type ChangeFile, type ChangeFileGroup, type ChangeScope } from '../change-workspace'
import ActionButton from './ActionButton.vue'
import ChangeFileTree from './ChangeFileTree.vue'

const props = defineProps<{
  scope: ChangeScope
  files: readonly ChangeFile[]
  groups?: readonly ChangeFileGroup[] | undefined
  selected: string
  totals?: GitLineTotals | undefined
  summaryHint?: string | undefined
  disabled?: boolean
  loading?: boolean
  conflicts?: boolean
  turnAvailable?: boolean
  refreshDisabled?: boolean | undefined
}>()
const treeOpen = defineModel<boolean>('treeOpen', { required: true })
const emit = defineEmits<{ scope: [scope: ChangeScope]; select: [path: string, group?: string]; openFile: [path: string, group?: string]; refresh: [] }>()
const detailWidth = ref(68)
const fileTree = ref<InstanceType<typeof ChangeFileTree>>()
const textToolsDisabled = computed(() => props.scope === 'conflict' || !props.selected)
const options = computed(() => changeScopeOptions(props.scope, { turnAvailable: props.turnAvailable, conflicts: props.conflicts }))
const statusMeta = liveI18n(() => ([
  { code: 'A', label: t('新增'), kind: 'added' },
  { code: 'M', label: t('修改'), kind: 'modified' },
  { code: 'D', label: t('删除'), kind: 'deleted' },
  { code: 'R', label: t('重命名'), kind: 'renamed' },
  { code: 'C', label: t('复制'), kind: 'copied' },
  { code: 'T', label: t('类型变化'), kind: 'modified' },
  { code: '?', label: t('未跟踪'), kind: 'untracked' },
  { code: 'U', label: t('冲突'), kind: 'conflicted' },
] as const))

function normalizeStatusCode(raw: string): string {
  const s = raw.trim().toUpperCase()
  if (!s) return 'M'
  if (s.includes('?')) return '?'
  if (s.includes('U') || s === 'AA' || s === 'DD') return 'U'
  if (s.startsWith('R')) return 'R'
  if (s.startsWith('C')) return 'C'
  if (s.includes('A')) return 'A'
  if (s.includes('D')) return 'D'
  if (s.includes('T')) return 'T'
  return 'M'
}

const statusCounts = computed(() => {
  const counts = new Map<string, number>()
  for (const file of props.files) {
    const code = normalizeStatusCode(file.status)
    counts.set(code, (counts.get(code) ?? 0) + 1)
  }
  return statusMeta
    .map(meta => ({ ...meta, count: counts.get(meta.code) ?? 0 }))
    .filter(item => item.count > 0)
})

function changeScope(value: string) {
  const option = options.value.find(scope => scope.value === value)
  if (option) emit('scope', option.value)
}
async function searchFiles() {
  treeOpen.value = true
  await nextTick()
  fileTree.value?.focusSearch()
}
</script>

<template>
  <section class="change-workbench" :data-tree-open="treeOpen || undefined" :aria-label="t('变更工作区')">
    <header class="change-toolbar">
      <div class="change-toolbar-leading">
        <div class="change-scope-pill">
          <BSelectButton class="change-scope-select" :model-value="scope" :options="options"
            :label="t('变更范围')" :disabled="disabled ?? false" @update:model-value="changeScope" />
          <div v-if="totals" class="change-scope-stats" role="group" :aria-label="t('Git 变更统计')" :title="summaryHint">
            <span class="git-additions">+{{ totals.additions.toLocaleString() }}</span>
            <span class="git-deletions">−{{ totals.deletions.toLocaleString() }}</span>
          </div>
          <span v-else-if="files.length" class="change-scope-stats change-summary-count" :title="summaryHint">{{ files.length }} {{ t('个文件') }}</span>
        </div>
        <div v-if="statusCounts.length" class="change-status-pill" role="group" :aria-label="t('文件变更分类统计')">
          <span v-for="item in statusCounts" :key="item.code" class="change-status-badge" :data-kind="item.kind"
            :title="t('{0} {1} 个文件', { 0: item.label, 1: item.count })" :aria-label="`${item.label} ${item.count}`">
            <span class="change-status-code">{{ item.code }}</span><span class="change-status-num">{{ item.count }}</span>
          </span>
        </div>
      </div>
      <div class="change-toolbar-actions">
        <slot name="primary" />
        <div class="change-tools-pill" role="group" :aria-label="t('变更操作')">
          <slot name="tools" />
          <ActionButton v-if="!treeOpen" variant="ghost" size="sm" icon-only :label="t('筛选变更文件')" @click="searchFiles"><FileSearch aria-hidden="true" /></ActionButton>
          <ActionButton variant="ghost" size="sm" icon-only :label="t('刷新变更')" :disabled="refreshDisabled ?? false" @click="emit('refresh')"><RefreshCw aria-hidden="true" /></ActionButton>
          <span class="change-tools-divider" aria-hidden="true" />
          <ActionButton variant="ghost" size="sm" icon-only :label="t('自动换行')" :disabled="textToolsDisabled"
            :aria-pressed="changeDiffDisplay.wrap" @click="changeDiffDisplay.wrap = !changeDiffDisplay.wrap"><TextWrap aria-hidden="true" /></ActionButton>
          <ActionButton variant="ghost" size="sm" icon-only :label="t('折叠未修改的行')" :disabled="textToolsDisabled"
            :aria-pressed="changeDiffDisplay.hideContext" @click="changeDiffDisplay.hideContext = !changeDiffDisplay.hideContext">
            <ChevronsUpDown v-if="changeDiffDisplay.hideContext" aria-hidden="true" />
            <ChevronsDownUp v-else aria-hidden="true" />
          </ActionButton>
          <ActionButton variant="ghost" size="sm" icon-only :label="t('并排显示差异')" :disabled="textToolsDisabled"
            :aria-pressed="changeDiffDisplay.split" @click="changeDiffDisplay.split = !changeDiffDisplay.split">
            <Columns2 aria-hidden="true" />
          </ActionButton>
        </div>
        <ActionButton class="change-tree-button" variant="ghost" size="sm" icon-only
          :label="treeOpen ? t('隐藏已更改的文件') : t('显示已更改的文件')"
          :aria-pressed="treeOpen" @click="treeOpen = !treeOpen"><Folders aria-hidden="true" /></ActionButton>
      </div>
    </header>
    <slot name="status" />
    <BSplitView v-model="detailWidth" :label="t('变更浏览')" :primary-label="t('变更详情')" :secondary-label="t('已更改的文件列表')"
      :min="44" :max="76" :responsive="false" :disabled="!treeOpen" class="change-split">
      <template #primary><slot /></template>
      <template #secondary>
        <ChangeFileTree ref="fileTree" :files="files" :groups="groups" :selected="selected" :disabled="disabled ?? false" :loading="loading ?? false"
          @select="(path, group) => emit('select', path, group)" @open-file="(path, group) => emit('openFile', path, group)">
          <template v-if="$slots.groupActions" #groupActions="slotProps"><slot name="groupActions" v-bind="slotProps" /></template>
          <template v-if="$slots.fileActions" #fileActions="slotProps"><slot name="fileActions" v-bind="slotProps" /></template>
        </ChangeFileTree>
      </template>
    </BSplitView>
    <footer v-if="$slots.footer" class="change-footer"><slot name="footer" /></footer>
  </section>
</template>

<style scoped>
.change-workbench { display: flex; flex: 1; flex-direction: column; height: 100%; min-width: 0; min-height: 0; container: change-workbench / inline-size; }
.change-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; min-height: 44px; flex: none; min-width: 0; padding: 6px 8px; border-bottom: 1px solid var(--au-line); }
.change-toolbar-leading { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
.change-scope-pill, .change-tools-pill, .change-status-pill { display: inline-flex; align-items: center; min-height: 32px; border: 1px solid var(--au-line); border-radius: 999px; background: var(--au-surface); transition: border-color 140ms ease; }
.change-status-pill { gap: 8px; padding: 0 10px; font: 12px/16px var(--au-font-mono); font-variant-numeric: tabular-nums; white-space: nowrap; }
.change-status-badge { display: inline-flex; align-items: center; gap: 3px; }
.change-status-code { font-weight: 600; }
.change-status-badge[data-kind='added'], .change-status-badge[data-kind='untracked'] { color: var(--au-success-text); }
.change-status-badge[data-kind='modified'] { color: var(--au-warning); }
.change-status-badge[data-kind='deleted'], .change-status-badge[data-kind='conflicted'] { color: var(--au-danger); }
.change-status-badge[data-kind='renamed'], .change-status-badge[data-kind='copied'] { color: var(--au-accent-text); }
.change-scope-pill { min-width: 0; max-width: 100%; padding: 2px; gap: 2px; }
.change-scope-pill:has([data-state='open']) { border-color: var(--au-control-hover-border); }
.change-scope-pill :deep(.change-scope-select.au-button.au-select-button.au-select-trigger) {
  min-height: 26px; height: 26px; min-width: 0; padding: 0 7px 0 9px; gap: 4px;
  border: 0; border-radius: 999px; box-shadow: none; background: transparent;
  font-size: 13px; font-weight: 550; color: var(--au-text);
}
.change-scope-pill :deep(.change-scope-select.au-button.au-select-button.au-select-trigger:is(:hover, :active, [data-state='open']):not(:disabled)) {
  border: 0; box-shadow: none; background: var(--au-bg);
}
.change-scope-pill :deep(.change-scope-select .au-select-value) { color: var(--au-text); }
.change-scope-pill :deep(.change-scope-select .au-select-chevron) { width: 12px; height: 12px; color: var(--au-text-secondary); }
.change-scope-stats { display: flex; align-items: center; flex: none; gap: 5px; margin-inline-start: 2px; padding-inline: 7px 9px; border-inline-start: 1px solid var(--au-line); white-space: nowrap; font-size: 12px; line-height: 16px; font-variant-numeric: tabular-nums; }
.change-toolbar-actions { display: flex; align-items: center; flex: none; gap: 6px; margin-inline-start: auto; }
.change-tools-pill { padding: 2px 3px; gap: 1px; }
.change-tools-divider { width: 1px; height: 14px; margin-inline: 3px; background: var(--au-line); flex: none; }
.change-toolbar-actions :deep(.au-button) { width: 28px; min-width: 28px; min-height: 28px; height: 28px; padding: 0; gap: 0; border: 0; border-radius: 999px; box-shadow: none; background: transparent; color: var(--au-text-secondary); }
.change-toolbar-actions :deep(.change-commit-button.au-button) {
  width: auto; min-width: 0; min-height: 32px; height: 32px; padding: 0 11px; gap: 5px;
  border: 1px solid var(--au-line); border-radius: 999px;
  background: var(--au-surface); color: var(--au-text);
  font-size: 12.5px; font-weight: 500;
}
.change-toolbar-actions :deep(.change-commit-button.au-button:not(:disabled):hover) { background: var(--au-bg); border-color: var(--au-control-hover-border); color: var(--au-text); }
.change-toolbar-actions :deep(.change-commit-button.au-button .lucide) { width: 14px; height: 14px; }
.change-toolbar-actions :deep(.change-tree-button.au-button) { width: 32px; min-width: 32px; min-height: 32px; height: 32px; border: 1px solid var(--au-line); background: var(--au-surface); color: var(--au-text-secondary); }
.change-toolbar-actions :deep(.au-button:not(:disabled):hover) { background: var(--au-bg); color: var(--au-text); }
.change-tools-pill :deep(.au-button[aria-pressed='true']) { background: var(--au-selection-surface); color: var(--au-text); }
.change-toolbar-actions :deep(.change-tree-button.au-button[aria-pressed='true']) {
  background: var(--au-selection-surface);
  border-color: color-mix(in srgb, var(--au-accent) 28%, var(--au-line));
  color: var(--au-text);
}
.change-toolbar-actions :deep(.au-button[aria-pressed='true']:not(:disabled):hover) {
  background: color-mix(in srgb, var(--au-selection-surface) 84%, var(--au-text) 8%);
  color: var(--au-text);
}
.change-toolbar :deep(.au-button:focus-visible) { outline: 2px solid var(--au-focus); outline-offset: -2px; }
.change-toolbar-actions :deep(.au-button .lucide) { width: 15px; height: 15px; stroke-width: 1.7; }
.change-split { flex: 1; min-width: 0; min-height: 0; border: 0; border-radius: 0; gap: 0; }
.change-split > :deep(.au-split-primary) { min-width: 0; }
.change-split > :deep(.au-split-secondary) { min-width: 0; container: change-files / inline-size; background: var(--au-bg); }
.change-split > :deep(.au-split-handle) { flex-basis: 5px; background: linear-gradient(to right, transparent 2px, var(--au-line) 2px 3px, transparent 3px); }
.change-split > :deep(.au-split-handle:not(:hover, :focus-visible) > span) { opacity: 0; }
.change-split > :deep(.au-split-primary > .au-scroll-area-viewport > .au-scroll-area-content) { display: flex; flex-direction: column; width: 100%; min-width: 0; min-height: 100%; }
.change-split > :deep(.au-split-secondary > .au-scroll-area-viewport) { overflow: hidden !important; }
.change-split > :deep(.au-split-secondary > .au-scroll-area-viewport > .au-scroll-area-content) { width: 100%; height: 100%; min-width: 0; }
.change-workbench:not([data-tree-open]) .change-split > :deep(:is(.au-split-secondary, .au-split-handle)) { display: none; }
.change-workbench:not([data-tree-open]) .change-split > :deep(.au-split-primary) { flex: 1 1 auto; }
.change-footer { display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 6px; padding: 6px 8px; border-top: 1px solid var(--au-line); flex: none; }
@container change-workbench (max-width: 380px) {
  .change-toolbar { gap: 4px; padding-inline: 5px; }
}
</style>
