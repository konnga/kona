<script setup lang="ts">
import { t } from '../i18n'
import { computed, nextTick, onUnmounted, reactive, ref, watch } from 'vue'
import { BButton, BDisclosureGroup, BScrollArea } from '@buddy-ui/vue'
import type { Snapshot } from '../../../shared/protocol'
import type { Task, PendingWork } from '../../../shared/tasks'
import { sessionActive } from '../../../shared/tasks'
import type { DelegationDetail } from '../../../shared/delegations'
import { collaborationRows, resultVersion, type CollaborationPosition, type CollaborationTarget } from '../task-collaboration'

const props = defineProps<{ task: Task | null; sessionId: string; snapshot: Snapshot; available: boolean; active: boolean; draft: string; hasReturn: boolean }>()
const emit = defineEmits<{
  open: [target: CollaborationTarget]; parent: [task: Task]; manage: []; changed: []
  feedback: [value: { sessionId: string; text: string }]
  presence: [value: boolean]
}>()
const loaded = ref<{ taskId: string; detail: DelegationDetail; dependencies: Record<string, string[]> } | null>(null)
const error = ref(''), loading = ref(false), busy = ref('')
const opened = reactive<Record<string, boolean>>({}), expanded = reactive<Record<string, boolean>>({})
const added = reactive<Record<string, { version: string; text: string }>>({})
const root = ref<HTMLElement>(), scroll = ref<InstanceType<typeof BScrollArea>>()
const detail = computed(() => loaded.value && loaded.value.taskId === props.task?.id ? loaded.value.detail : null)
const rows = computed(() => detail.value ? collaborationRows(detail.value, props.snapshot, loaded.value!.dependencies) : [])
watch(() => rows.value.length > 0, value => emit('presence', value), { immediate: true })
const parent = computed(() => detail.value?.parent ? props.snapshot.tasks?.find(task => task.id === detail.value!.parent!.id) ?? detail.value.parent : null)
const writable = computed(() => props.available && props.task?.currentSessionId === props.sessionId && props.task.status !== 'accepted'
  && !props.snapshot.sessions.some(session => props.task?.sessionIds.includes(session.id) && sessionActive(session.state)))
let generation = 0, reading: { key: string; promise: Promise<void> } | null = null
const key = () => props.task && props.active && props.available ? `${props.task.id}:${props.task.revision}` : ''
function failure(cause: unknown) { return cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('暂时无法读取子任务。') }
function refresh(): Promise<void> {
  const current = key(), taskId = props.task?.id
  if (!current || !taskId || !window.desktop) return Promise.resolve()
  if (reading?.key === current) return reading.promise
  const seq = ++generation; loading.value = true; error.value = ''
  const promise = (async () => {
    try {
      const task = await window.desktop!.task(taskId)
      const queue = task.delegation?.children.length ? await window.desktop!.taskQueue(taskId) : null
      if (seq !== generation || current !== key()) return
      loaded.value = { taskId, detail: task.delegation ?? { parent: null, children: [], result: null }, dependencies: queue?.dependencies ?? {} }
    } catch (cause) { if (seq === generation && current === key()) error.value = failure(cause) }
    finally { if (seq === generation) { loading.value = false; reading = null } }
  })()
  reading = { key: current, promise }; return promise
}
watch(key, (value, old) => {
  if (props.task?.id !== loaded.value?.taskId) loaded.value = null
  if (!value) { generation++; reading = null; loading.value = false; return }
  if (value !== old) void refresh()
}, { immediate: true })
watch(() => props.sessionId, () => { error.value = ''; busy.value = '' })
onUnmounted(() => { generation++ })
function capture(): CollaborationPosition | null {
  if (!props.task) return null
  const button = document.activeElement as HTMLElement | null
  return { taskId: props.task.id, top: scroll.value?.viewport?.scrollTop ?? 0,
    childId: button?.closest<HTMLElement>('[data-child-id]')?.dataset.childId ?? '', action: button?.dataset.collaborationAction ?? '' }
}
async function restore(position: CollaborationPosition | null, isCurrent: () => boolean = () => true) {
  await refresh(); await nextTick()
  if (!isCurrent() || !position || position.taskId !== props.task?.id || !props.active) return
  const row = [...(root.value?.querySelectorAll<HTMLElement>('[data-child-id]') ?? [])].find(row => row.dataset.childId === position.childId)
  const button = [...(row?.querySelectorAll<HTMLButtonElement>('[data-collaboration-action]') ?? [])].find(button => button.dataset.collaborationAction === position.action && !button.disabled)
    ?? row?.querySelector<HTMLElement>('.collaboration-title') ?? root.value
  button?.focus({ preventScroll: true }); scroll.value?.scrollTo({ top: position.top })
}
defineExpose({ capture, restore, refresh })
function open(task: Task, view: CollaborationTarget['view'], pending?: PendingWork) { emit('open', { task, view, ...(pending ? { pending } : {}) }) }
function pendingLabel(item: PendingWork) { return item.kind === 'approval' ? item.request?.kind === 'question' ? t('回答问题') : t('处理确认') : item.kind === 'code-review' ? t('复审批注') : item.kind === 'failure' ? t('查看失败') : t('检查结果') }
function included(childId: string) {
  const row = rows.value.find(row => row.child.task.id === childId), record = added[`${props.sessionId}:${childId}`]
  return !!row?.child.result && !row.child.stale && !!record && record.version === resultVersion(row.child.result) && props.draft.includes(record.text.trim())
}
async function feedback(childId: string) {
  if (!writable.value || busy.value || !props.task || !window.desktop) return
  const taskId = props.task.id, sessionId = props.sessionId, result = rows.value.find(row => row.child.task.id === childId)?.child.result
  if (!result || rows.value.find(row => row.child.task.id === childId)?.child.stale) return
  busy.value = childId; error.value = ''
  try {
    const value = await window.desktop.taskResultFeedback(taskId, childId)
    if (taskId !== props.task?.id || sessionId !== props.sessionId || !props.active) return
    if (value.sessionId !== sessionId || props.task.currentSessionId !== sessionId) throw new Error(t('父任务会话已变化，请重新检查结果。'))
    const current = rows.value.find(row => row.child.task.id === childId)?.child
    if (!writable.value || !current?.result || current.stale || resultVersion(current.result) !== resultVersion(result)) throw new Error(t('子任务结果已变化，请重新检查。'))
    added[`${sessionId}:${childId}`] = { version: resultVersion(result), text: value.text }
    emit('feedback', value)
  } catch (cause) { if (taskId === props.task?.id && sessionId === props.sessionId) error.value = failure(cause) }
  finally { if (taskId === props.task?.id && sessionId === props.sessionId) busy.value = '' }
}
async function stop(id: string) {
  if (!props.available || busy.value || !window.desktop) return
  const taskId = props.task?.id; busy.value = id; error.value = ''
  try { await window.desktop.stop(id); emit('changed') }
  catch (cause) { if (taskId === props.task?.id) error.value = failure(cause) }
  finally { if (taskId === props.task?.id) busy.value = '' }
}
</script>
<template>
  <section v-if="task && (rows.length || parent && !hasReturn || error)" ref="root" class="session-collaboration" :aria-label="t('任务协作')" tabindex="-1">
    <p v-if="error" role="alert" class="inspection-error">{{ error }} <BButton size="sm" variant="ghost" :disabled="loading || !available" @click="refresh">{{ t('重新读取') }}</BButton></p>
    <BButton v-if="parent && !hasReturn" variant="ghost" size="sm" @click="emit('parent', parent)">{{ t('父任务：') }}{{ parent.title }}</BButton>
    <BDisclosureGroup v-if="rows.length" :open="opened[task.id] ?? true" variant="plain" :label="t('子任务 · {0}', { 0: rows.length })" @update:open="opened[task.id] = $event">
      <BScrollArea ref="scroll" :label="t('子任务进展')" class="collaboration-list" :style="{ height: `min(34vh, ${Math.min(rows.length * 116, 350)}px)` }">
        <article v-for="row in rows" :key="row.child.task.id" class="collaboration-card" :data-child-id="row.child.task.id" :aria-label="t('协作 {0}', { 0: row.child.task.title })">
          <div class="collaboration-heading"><BButton class="collaboration-title" variant="ghost" size="sm" data-collaboration-action="open" @click="open(row.child.task, 'conversation')">{{ row.child.task.title }}</BButton><span class="collaboration-state">{{ included(row.child.task.id) ? t('已加入草稿') : row.state }}</span></div>
          <div class="collaboration-context"><span class="collaboration-agent">{{ row.entry?.agent ?? t('未找到执行会话') }}</span><span v-if="row.summary" class="collaboration-summary">{{ row.summary.length > 160 ? row.summary.slice(0, 160) + '…' : row.summary }}</span></div>
          <div class="collaboration-actions">
            <BButton v-if="row.pending[0]" size="sm" data-collaboration-action="pending" @click="open(row.child.task, 'request', row.pending[0])">{{ pendingLabel(row.pending[0]) }}</BButton>
            <BButton v-else-if="row.child.task.status === 'accepted' && (!row.child.result || row.child.stale)" size="sm" data-collaboration-action="return" @click="open(row.child.task, 'task')">{{ t('回传结果') }}</BButton>
            <BButton v-else-if="row.run && !row.active" size="sm" data-collaboration-action="results" @click="open(row.child.task, 'results')">{{ t('检查结果') }}</BButton>
            <BButton v-else-if="row.child.task.status === 'todo' && !row.waiting.length && !row.queued" size="sm" data-collaboration-action="execute" :disabled="!available || !!busy" @click="open(row.child.task, 'execute')">{{ t('执行子任务') }}</BButton>
            <BButton v-if="row.child.result && !row.child.stale" size="sm" variant="ghost" data-collaboration-action="feedback" :disabled="!writable || !!busy || included(row.child.task.id)" @click="feedback(row.child.task.id)">{{ t('检查并加入草稿') }}</BButton>
            <BButton v-if="row.active && row.entry" size="sm" variant="ghost" :disabled="!available || !!busy || row.entry.session.state === 'stopping'" @click="stop(row.entry.session.id)">{{ t('停止') }}</BButton>
            <BButton size="sm" variant="ghost" :aria-expanded="expanded[row.child.task.id] ?? false" :aria-controls="`collaboration-detail-${row.child.task.id}`" @click="expanded[row.child.task.id] = !expanded[row.child.task.id]">{{ t('详情') }}</BButton>
          </div>
          <div v-if="expanded[row.child.task.id]" :id="`collaboration-detail-${row.child.task.id}`" role="region" :aria-label="t('{0}的目标与结果', { 0: row.child.task.title })">
            <p class="collaboration-copy">{{ row.child.task.goal }}</p>
            <p v-if="row.child.result" class="collaboration-copy">{{ row.child.result.summary }}</p>
            <ul v-if="row.child.result?.files.length" class="collaboration-files"><li v-for="file in row.child.result.files.slice(0, 50)" :key="file.path">{{ file.path }}</li></ul>
            <div v-for="item in row.pending.slice(1)" :key="item.key" class="collaboration-request"><span>{{ item.kind === 'approval' ? [item.request?.title, item.request?.target].filter(Boolean).join(' · ') : pendingLabel(item) }}</span><BButton size="sm" variant="ghost" :data-collaboration-action="item.key" @click="open(row.child.task, 'request', item)">{{ pendingLabel(item) }}</BButton></div>
          </div>
        </article>
      </BScrollArea>
      <BButton size="sm" variant="ghost" class="collaboration-manage" @click="emit('manage')">{{ t('管理分派与依赖') }}</BButton>
    </BDisclosureGroup>
  </section>
</template>
<style>
.session-collaboration { flex: none; min-width: 0; padding: 8px 20px; border-bottom: 1px solid var(--au-line); }
.collaboration-list { min-width: 0; }
.collaboration-card { padding: 10px 4px; border-bottom: 1px solid var(--au-line); }
.collaboration-card:last-child { border-bottom: 0; }
.collaboration-heading, .collaboration-actions, .collaboration-request { display: flex; align-items: center; gap: 8px; }
.collaboration-heading { justify-content: space-between; align-items: flex-start; }
.collaboration-card .collaboration-title { padding: 0; height: auto; min-height: 0; white-space: normal; text-align: left; justify-content: flex-start; overflow-wrap: anywhere; }
.collaboration-state { flex: none; color: var(--au-text-secondary); font-size: 12px; }
.collaboration-context { display: flex; flex-wrap: wrap; align-items: baseline; column-gap: 12px; row-gap: 3px; margin-top: 7px; }
.collaboration-agent { color: var(--au-text-secondary); font-size: 12px; }
.collaboration-summary, .collaboration-copy { font-size: 13px; line-height: 1.55; overflow-wrap: anywhere; }
.collaboration-copy { margin: 7px 0; }
.collaboration-copy { white-space: pre-wrap; }
.collaboration-actions { flex-wrap: wrap; margin-block: 8px; }
.collaboration-files { font-size: 12px; padding-left: 20px; overflow-wrap: anywhere; }
.collaboration-request > span { flex: 1; min-width: 0; font-size: 12px; overflow-wrap: anywhere; }
.collaboration-manage { margin-top: 6px; }
@media (max-width: 767px) { .session-collaboration { padding-inline: 14px; } }
</style>
