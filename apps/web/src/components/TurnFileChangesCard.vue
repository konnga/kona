<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import { BButton } from '@buddy-ui/vue'
import { ChevronDown, FileDiff } from '@lucide/vue'
import { computed, inject, useId } from 'vue'
import { conversationWorkspaceKey } from '../conversation-workspace'
import { useConversationDisclosure } from '../conversation-disclosure'
import type { TurnFileChanges } from '../turn-file-changes'

const props = defineProps<{ summary: TurnFileChanges; identity: string }>()
const workspace = inject(conversationWorkspaceKey, undefined)
const expanded = useConversationDisclosure(() => `files:${props.identity}`)
const listId = useId()
const previewCount = 3
const visibleFiles = computed(() => (expanded.value ? props.summary.files : props.summary.files.slice(0, previewCount)).map(file => {
  const nameAt = file.path.lastIndexOf('/') + 1
  return { ...file, directory: file.path.slice(0, nameAt), name: file.path.slice(nameAt) }
}))
const remaining = computed(() => Math.max(0, props.summary.files.length - previewCount))
const heading = computed(() => t('{0} {1} 个文件', { 0: props.summary.observed ? t('改动') : props.summary.partial ? t('已记录') : t('已编辑'), 1: props.summary.total }))
const changes = liveI18n(() => ({ added: t('新增'), modified: t('修改'), deleted: t('删除'), reported: t('文件记录') }))
function openFile(path: string, deleted: boolean) {
  if (deleted) workspace?.value?.openChanges(path)
  else workspace?.value?.openFile({ path })
}
</script>

<template>
  <section class="turn-file-changes" :aria-label="t('本轮文件修改概要')">
    <header class="turn-change-header">
      <span class="turn-change-icon"><FileDiff aria-hidden="true" /></span>
      <div class="turn-change-summary">
        <strong :aria-description="summary.observed ? t('执行期间观察到的目录变化，可能包含外部修改。') : undefined">{{ heading }}</strong>
        <span v-if="summary.counts" class="turn-change-counts" :aria-description="t('按本轮已记录的补丁统计')">
          <span v-if="summary.counts.additions" class="git-additions">+{{ summary.counts.additions }}</span>
          <span v-if="summary.counts.deletions" class="git-deletions">−{{ summary.counts.deletions }}</span>
        </span>
      </div>
      <BButton v-if="workspace" size="sm" class="turn-change-review" :aria-description="t('查看当前工作区的改动')" @click="workspace.openChanges()">{{ t('查看变更') }}</BButton>
    </header>
    <ul :id="listId" class="turn-change-list">
      <li v-for="file in visibleFiles" :key="file.path" class="turn-change-row">
        <BButton v-if="workspace && file.target" variant="ghost" size="sm" class="turn-change-file"
          :aria-label="`${file.change === 'deleted' ? t('查看当前差异') : t('打开文件')} ${file.path}`"
          @click="openFile(file.target, file.change === 'deleted')">
          <span class="turn-change-path"><span class="turn-change-directory">{{ file.directory }}</span><span class="turn-change-name">{{ file.name }}</span></span>
          <span v-if="file.counts" class="turn-change-counts" :aria-description="t('按本轮已记录的补丁统计')">
            <span v-if="file.counts.additions" class="git-additions">+{{ file.counts.additions }}</span>
            <span v-if="file.counts.deletions" class="git-deletions">−{{ file.counts.deletions }}</span>
          </span>
          <span v-else class="turn-change-kind">{{ changes[file.change] }}</span>
        </BButton>
        <template v-else>
          <span class="turn-change-path"><span class="turn-change-directory">{{ file.directory }}</span><span class="turn-change-name">{{ file.name }}</span></span>
          <span v-if="file.counts" class="turn-change-counts" :aria-description="t('按本轮已记录的补丁统计')">
            <span v-if="file.counts.additions" class="git-additions">+{{ file.counts.additions }}</span>
            <span v-if="file.counts.deletions" class="git-deletions">−{{ file.counts.deletions }}</span>
          </span>
          <span v-else class="turn-change-kind">{{ changes[file.change] }}</span>
        </template>
      </li>
    </ul>
    <div v-if="remaining || summary.total > summary.files.length" class="turn-change-footer">
      <BButton v-if="remaining" variant="ghost" size="sm" :aria-expanded="expanded" :aria-controls="listId" @click="expanded = !expanded">
        {{ expanded ? t('收起文件') : t('再显示 {0} 个文件', { 0: remaining }) }}<ChevronDown aria-hidden="true" />
      </BButton>
      <small v-if="summary.total > summary.files.length && (expanded || !remaining)">{{ t('完整文件记录见工作区的「结果」') }}</small>
    </div>
  </section>
</template>

<style scoped>
.turn-file-changes {
  align-self: stretch;
  min-width: 0;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-card);
  background: var(--au-surface);
  color: var(--au-text);
  font-size: 13px;
}
.turn-file-changes-inline { margin: 10px 0 6px var(--conversation-assistant-indent, 0px); }
.turn-change-header { display: flex; align-items: center; gap: 10px; padding: 10px 12px; }
.turn-change-icon { display: grid; place-items: center; flex: none; width: 34px; height: 34px; border-radius: var(--au-radius-small); background: var(--au-bg); color: var(--au-text-secondary); }
.turn-change-icon .lucide { width: 17px; height: 17px; }
.turn-change-summary { display: grid; flex: 1; min-width: 0; gap: 1px; }
.turn-change-summary strong { font-size: 14px; font-weight: 600; }
.turn-change-review { flex: none; }
.turn-change-counts { display: inline-flex; flex: none; gap: 5px; font-variant-numeric: tabular-nums; }
.turn-change-list { list-style: none; margin: 0; padding: 4px 8px; border-top: 1px solid var(--au-line); }
.turn-change-row { display: flex; align-items: center; min-width: 0; gap: 8px; }
.turn-change-file.au-button { display: flex; width: 100%; flex: 1 1 auto; min-width: 0; justify-content: flex-start; gap: 8px; padding-inline: 8px; text-align: start; font-size: inherit; font-weight: 400; }
.turn-change-path { display: flex; flex: 1; min-width: 0; white-space: nowrap; }
.turn-change-row > .turn-change-path { padding: 6px 0; }
.turn-change-directory, .turn-change-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.turn-change-directory { color: var(--au-text-secondary); }
.turn-change-name { max-width: 100%; flex: 0 0 auto; color: var(--au-text); font-weight: 500; }
.turn-change-kind { flex: none; color: var(--au-text-secondary); font-size: 12px; }
.turn-change-footer { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding: 0 10px 5px; }
.turn-change-footer .au-button { padding-inline: 2px; }
.turn-change-footer .lucide { width: 14px; height: 14px; }
.turn-change-footer [aria-expanded='true'] .lucide { transform: rotate(180deg); }
.turn-change-footer small { color: var(--au-text-secondary); font-size: 12px; }
@media (max-width: 767px) {
  .turn-change-header { padding-inline: 8px; gap: 6px; }
  .turn-change-list, .turn-change-footer { padding-inline: 8px; }
  .turn-change-icon { width: 30px; height: 30px; }
}
</style>
