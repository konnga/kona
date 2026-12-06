<script setup lang="ts">
import type { PlanDraftReference, PlanFeedback } from '../plan-feedback'
import type { ReviewDraftReference, ReviewFeedback } from '../diff-review'
import { computed, ref, watch } from 'vue'
import { BButton, BTabView } from '@buddy-ui/vue'
import type { ChatItem, Session, Snapshot } from '../../../shared/protocol'
import type { Task } from '../../../shared/tasks'
import type { RunResultTarget } from '../../../shared/run-results'
import FilePanel from './FilePanel.vue'
import WorkspacePanel from './WorkspacePanel.vue'
import GitPanel from './GitPanel.vue'
import GitHistoryPanel from './GitHistoryPanel.vue'
import TaskDetails from './TaskDetails.vue'
import SessionResults from './SessionResults.vue'

const props = defineProps<{ open: boolean; view: string; session: Session; task: Task | null; snapshot: Snapshot; items: ChatItem[]; available: boolean; draftReference: PlanDraftReference | null; reviewReference: ReviewDraftReference | null; sentReviewTarget: { id: string } | null; resultTarget?: RunResultTarget | null }>()
const emit = defineEmits<{
  'update:open': [value: boolean]; 'update:view': [value: string]
  feedback: [value: { sessionId: string; text: string }]; workspaceChanged: [cwd: string]
  reviewFeedback: [value: ReviewFeedback]; clearReviewReference: []
  openSession: [id: string]; continueSession: [id: string]; execute: [task: Task]; reviewFiles: [id: string]; planFeedback: [value: PlanFeedback]; returnToDraft: []; taskFeedback: [value: { sessionId: string; text: string }]
}>()
const tabs = computed(() => [
  ...(props.task ? [{ value: 'task', label: '任务' }] : []),
  { value: 'results', label: '结果' },
  { value: 'files', label: '文件' }, { value: 'changes', label: '改动' },
  { value: 'commit', label: '提交' }, { value: 'history', label: '历史' },
])
const fileTarget = ref<{ path: string; source: 'results' | 'changes' } | null>(null)
function openReviewFile(path: string) {
  fileTarget.value = { path, source: 'changes' }
  emit('update:view', 'files')
}
function openResultFile(path?: string) {
  fileTarget.value = path ? { path, source: 'results' } : null
  emit('update:view', 'files')
}
watch([() => props.view, () => props.session.id, () => props.open], ([view, id, open], [, previousId]) => {
  if (view !== 'files' || id !== previousId || !open) fileTarget.value = null
})
function close(value: boolean) { if (!value) emit('update:open', false) }
function escape(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented || (event.target as HTMLElement)?.closest('.cm-search')) return
  const modal = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].some(element => element.getClientRects().length)
  if (!modal) {
    event.stopPropagation()
    if (props.view === 'changes' && props.reviewReference) emit('returnToDraft')
    else emit('update:open', false)
  }
}
</script>
<template>
  <aside class="session-workspace" aria-label="会话工作区" @keydown="escape">
    <BTabView :model-value="view" :tabs="tabs" label="工作区视图" keep-mounted variant="plain" class="workspace-dock-tabs" @update:model-value="emit('update:view', $event)">
      <template #actions><BButton variant="ghost" size="sm" aria-label="关闭工作区" tabindex="0" @click="emit('update:open', false)">×</BButton></template>
      <template #default="{ value }"><div class="workspace-dock-pane">
      <TaskDetails @task-feedback="emit('taskFeedback', $event)" @plan-feedback="emit('planFeedback', $event)" v-if="value === 'task'" :draft-reference="draftReference" @return-to-draft="emit('returnToDraft')" :task="task" :snapshot="snapshot" :available="available" embedded @open-session="emit('openSession', $event)" @execute="emit('execute', $event)" @review-files="emit('reviewFiles', $event)" />
      <SessionResults v-else-if="value === 'results'" :session="session" :task="task?.currentSessionId === session.id ? task : null" :snapshot="snapshot" :items="items" :available="available" :open="open && view === value" :target="resultTarget ?? null"
        @files="openResultFile" @changes="emit('update:view', 'changes')" @open-session="emit('openSession', $event)" @continue-session="emit('continueSession', $event)" @execute="emit('execute', $event)"
        @plan-feedback="emit('planFeedback', $event)" @task-feedback="emit('taskFeedback', $event)" />
      <FilePanel v-else-if="value === 'files'" :session="session" :open="open && view === value" :file-target="fileTarget" :return-label="fileTarget?.source === 'results' ? '返回结果' : '返回复审'" embedded hide-heading @update:open="close" @reference="emit('feedback', $event)" @return-to-review="emit('update:view', fileTarget?.source ?? 'changes')" />
      <WorkspacePanel v-else-if="value === 'changes'" :session="session" :open="open && view === value" :available="available" :reference="reviewReference" :sent-review-target="sentReviewTarget" embedded @update:open="close" @feedback="emit('reviewFeedback', $event)" @clear-reference="emit('clearReviewReference')" @return-to-draft="emit('returnToDraft')" @open-file="openReviewFile" />
      <GitPanel v-else-if="value === 'commit'" :session="session" :sessions="snapshot.sessions" :open="open && view === value" embedded @update:open="close" @workspace-changed="emit('workspaceChanged', $event)" />
      <GitHistoryPanel v-else-if="value === 'history'" :session="session" :sessions="snapshot.sessions" :open="open && view === value" embedded @update:open="close" @workspace-changed="emit('workspaceChanged', $event)" />
      </div></template>
    </BTabView>
  </aside>
</template>
