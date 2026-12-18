<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { BButton, BCheckbox, BSelectButton, BSheet, BSpinner, BScrollArea } from '@buddy-ui/vue'
import type { Task } from '../../../shared/tasks'
import type { Snapshot } from '../../../shared/protocol'
import type { DelegationChild } from '../../../shared/delegations'
import type { TaskQueuePlan, TaskQueueView, QueueEntry, QueueEntryState } from '../../../shared/task-queue'
const props = defineProps<{ parent: Task; children: DelegationChild[]; snapshot: Snapshot; available: boolean }>()
const emit = defineEmits<{ changed: []; openSession: [id: string] }>()
const root = ref<HTMLElement | null>(null), view = ref<TaskQueueView | null>(null), plan = ref<TaskQueuePlan | null>(null), queueOpen = ref(false), depsOpen = ref(false), selected = ref<string[]>([]), limit = ref('1'), editedChild = ref(''), dependencies = ref<string[]>([])
const busy = ref(false), writing = ref(false), error = ref('')
const batch = computed(() => view.value?.batch), active = computed(() => batch.value && batch.value.status !== 'finished')
const editableChildren = computed(() => props.children.filter(c => ['todo', 'in_progress'].includes(c.task.status) && !props.snapshot.sessions.some(s => c.task.sessionIds.includes(s.id) && ['starting', 'running', 'awaiting', 'stopping'].includes(s.state))))
const labels: Record<QueueEntryState, string> = liveI18n(() => ({ queued: t('待执行'), running: t('运行中'), completed: t('本轮结束'), failed: t('失败'), cancelled: t('已取消'), interrupted: t('已中断'), blocked: t('需重新检查') }))
const dagLayers = computed(() => {
  const deps = view.value?.dependencies ?? {}
  const map = new Map(props.children.map(c => [c.task.id, c]))
  const depth = new Map<string, number>()
  const visiting = new Set<string>()
  function levelOf(id: string): number {
    if (depth.has(id)) return depth.get(id)!
    if (visiting.has(id)) return 0
    visiting.add(id)
    const parents = (deps[id] ?? []).filter(dep => map.has(dep))
    const val = parents.length ? Math.max(...parents.map(levelOf)) + 1 : 0
    visiting.delete(id)
    depth.set(id, val)
    return val
  }
  const buckets = new Map<number, DelegationChild[]>()
  for (const child of props.children) {
    const lvl = levelOf(child.task.id)
    const list = buckets.get(lvl) ?? []
    list.push(child)
    buckets.set(lvl, list)
  }
  return [...buckets.entries()].sort((a, b) => a[0] - b[0]).map(([stage, items]) => ({ stage: stage + 1, items }))
})
let generation = 0, loading = false, timer: ReturnType<typeof setInterval> | undefined, opener: HTMLElement | null = null
function failure(value: unknown) { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('队列操作失败。') }
function title(id: string) { return props.children.find(c => c.task.id === id)?.task.title ?? id }
function entryLabel(entry: QueueEntry) { const state = props.snapshot.sessions.find(s => s.id === entry.target.sessionId)?.state; return entry.state === 'running' && state === 'awaiting' ? t('等待确认') : entry.state === 'running' && state === 'stopping' ? t('正在停止') : labels[entry.state] }
function entryReason(entry: QueueEntry) { const state = props.snapshot.sessions.find(s => s.id === entry.target.sessionId)?.state; return entry.state === 'running' && state === 'awaiting' ? t('等待本次工具确认。') : entry.state === 'running' && state === 'running' ? t('任务正在执行。') : entry.reason }
function focus(event: Event) { if (opener?.isConnected) { event.preventDefault(); opener.focus() } }
async function load() {
  if (loading || !props.available) return; loading = true; const id = props.parent.id, seq = generation
  try { const value = await window.desktop!.taskQueue(id); if (id === props.parent.id && seq === generation) view.value = value }
  catch (value) { if (seq === generation) error.value = failure(value) } finally { loading = false }
}
function clearPlan() { const value = plan.value; plan.value = null; generation++; if (value) void window.desktop!.discardTaskQueue(value.parentId, value.id).catch(() => {}) }
function close() { if (!writing.value) { clearPlan(); queueOpen.value = false; depsOpen.value = false } }
function openQueue() { clearPlan(); error.value = ''; opener = document.activeElement as HTMLElement; selected.value = editableChildren.value.map(c => c.task.id); queueOpen.value = true }
function openDependencies() { clearPlan(); error.value = ''; opener = document.activeElement as HTMLElement; editedChild.value = editableChildren.value[0]?.task.id ?? ''; dependencies.value = [...(view.value?.dependencies[editedChild.value] ?? [])]; depsOpen.value = true }
function toggle(id: string, checked: boolean) { selected.value = checked ? [...selected.value, id] : selected.value.filter(value => value !== id) }
function toggleDependency(id: string, checked: boolean) { dependencies.value = checked ? [...dependencies.value, id] : dependencies.value.filter(value => value !== id) }
async function mutate(action: () => Promise<unknown>) {
  if (busy.value || !props.available) return
  busy.value = true; error.value = ''
  try { await action(); emit('changed'); await load() } catch (value) { error.value = failure(value); await load() } finally { busy.value = false }
}
async function saveDependencies() {
  const child = props.children.find(c => c.task.id === editedChild.value)?.task; if (!child) return
  await mutate(async () => { await window.desktop!.setTaskDependencies(child.id, child.revision, [...dependencies.value]); depsOpen.value = false })
}
async function prepare() {
  clearPlan(); const seq = generation, id = props.parent.id
  await mutate(async () => { const value = await window.desktop!.prepareTaskQueue(id, props.parent.revision, [...selected.value], Number(limit.value)); if (seq !== generation) { await window.desktop!.discardTaskQueue(id, value.id); return }; plan.value = value })
}
async function apply() {
  const value = plan.value; if (!value) return
  writing.value = true; plan.value = null
  await mutate(async () => { await window.desktop!.applyTaskQueue(value.parentId, value.id); queueOpen.value = false })
  writing.value = false
}
async function control(action: 'pause' | 'resume' | 'cancel') { const value = batch.value; if (value) await mutate(() => window.desktop!.controlTaskQueue(props.parent.id, value.id, value.revision, action)) }
async function cancel(entryId: string) { await mutate(() => window.desktop!.cancelQueuedTask(props.parent.id, entryId)) }
watch(editedChild, id => { dependencies.value = [...(view.value?.dependencies[id] ?? [])] })
watch([selected, limit], clearPlan)
watch(() => props.parent.revision, () => { void load() })
onMounted(() => { void load(); timer = setInterval(() => { if (!document.hidden && root.value?.getClientRects().length) void load() }, 1200) })
onUnmounted(() => { clearPlan(); if (timer) clearInterval(timer) })
</script>
<template>
  <section ref="root" class="task-queue" :aria-label="t('任务依赖与队列')">
    <p v-if="error && !queueOpen && !depsOpen" role="alert" class="inspection-error">{{ error }}</p>
    <div class="task-actions"><BButton v-if="parent.status !== 'accepted'" size="sm" :disabled="busy || !available || !!active || !editableChildren.length" @click="openQueue">{{ t('安排执行队列') }}</BButton><BButton v-if="parent.status !== 'accepted'" size="sm" :disabled="busy || !available || !!active || !editableChildren.length" @click="openDependencies">{{ t('设置任务依赖') }}</BButton></div>
    <div v-for="child in children.filter(c => view?.dependencies[c.task.id]?.length)" :key="child.task.id" class="task-dependency-line"><span>{{ child.task.title }}</span><span>{{ t('等待') }} {{ view?.dependencies[child.task.id]?.map(title).join('、') }}</span></div>
    <div v-if="children.length >= 2" class="task-dag-flow" :aria-label="t('子任务依赖流图')">
      <div v-for="layer in dagLayers" :key="layer.stage" class="task-dag-stage">
        <span class="task-dag-stage-label">{{ t('阶段') }} {{ layer.stage }}</span>
        <div class="task-dag-nodes">
          <button
            v-for="child in layer.items"
            :key="child.task.id"
            type="button"
            class="task-dag-node"
            :data-status="child.task.status"
            @click="emit('openSession', child.task.currentSessionId)"
          >
            <strong>{{ child.task.title }}</strong>
            <small>{{ snapshot.sessions.find(s => s.id === child.task.currentSessionId)?.agentId ?? '' }} · {{ child.task.status === 'accepted' ? t('已验收') : child.task.status === 'review' ? t('待验收') : child.task.status === 'in_progress' ? t('进行中') : t('待开始') }}</small>
          </button>
        </div>
      </div>
    </div>
    <section v-if="batch" :aria-label="t('执行队列')" class="task-queue-batch">
      <div class="delegation-heading"><strong>{{ batch.status === 'active' ? t('正在调度') : batch.status === 'paused' ? t('队列已暂停') : t('本批调度已结束') }}</strong><span>{{ t('并发上限') }} {{ batch.concurrency }}</span></div>
      <p v-if="batch.note" role="status">{{ batch.note }}</p>
      <article v-for="entry in batch.entries" :key="entry.id" :aria-label="t('队列任务 {0}', { 0: entry.target.title })" class="task-queue-entry">
        <div class="delegation-heading"><BButton variant="ghost" @click="emit('openSession', entry.target.sessionId)">{{ entry.target.title }}</BButton><span>{{ entryLabel(entry) }}</span></div><p>{{ entryReason(entry) }}</p>
        <BButton v-if="entry.state === 'queued' || entry.state === 'running'" size="sm" :disabled="busy || !available" @click="cancel(entry.id)">{{ entry.state === 'running' ? t('停止这个任务') : t('取消排队') }}</BButton>
      </article>
      <div v-if="active" class="task-actions"><BButton :disabled="busy || !available" @click="control(batch.status === 'active' ? 'pause' : 'resume')">{{ batch.status === 'active' ? t('暂停调度') : t('继续调度') }}</BButton><BButton :disabled="busy || !available" @click="control('cancel')">{{ t('取消待执行项') }}</BButton></div>
    </section>
  </section>
  <BSheet :open="depsOpen" :title="t('任务依赖')" description="" side="right" class="delegation-sheet" @update:open="!$event && close()" @close-auto-focus="focus">
    <div class="delegation-form">
      <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
      <section class="sheet-card">
        <BSelectButton v-model="editedChild" :label="t('后续任务')" :options="editableChildren.map(c => ({ value: c.task.id, label: c.task.title }))" :disabled="busy" />
        <p class="muted">{{ t('所选前置任务验收并回传最新结果后，才能运行这个任务。') }}</p>
        <div class="delegation-checklist">
          <BCheckbox v-for="child in children.filter(c => c.task.id !== editedChild)" :key="child.task.id" :label="child.task.title" :model-value="dependencies.includes(child.task.id)" :disabled="busy" @update:model-value="toggleDependency(child.task.id, $event)" />
        </div>
      </section>
    </div>
    <template #footer>
      <BButton :disabled="busy" @click="close">{{ t('取消') }}</BButton>
      <BButton variant="primary" :disabled="busy || !editedChild" @click="saveDependencies">{{ t('保存依赖') }}</BButton>
    </template>
  </BSheet>
  <BSheet :open="queueOpen" :title="t('安排执行队列')" description="" side="right" class="delegation-sheet" @update:open="!$event && close()" @close-auto-focus="focus">
    <div class="delegation-form">
      <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
      <section class="sheet-card">
        <BSelectButton v-model="limit" :label="t('并发上限')" :options="[1, 2, 3, 4].map(value => ({ value: String(value), label: String(value) }))" :disabled="busy" />
        <div class="delegation-checklist">
          <BCheckbox v-for="child in editableChildren" :key="child.task.id" :label="child.task.title" :model-value="selected.includes(child.task.id)" :disabled="busy" @update:model-value="toggle(child.task.id, $event)" />
        </div>
        <p class="muted">{{ t('确认后会按依赖自动发送已保存的任务目标和计划；工具权限仍逐项确认，文件不会自动合并。') }}</p>
      </section>
      <div v-if="busy" class="git-remote-loading"><BSpinner :label="writing ? t('启动队列') : t('检查队列')" size="sm" /></div>
      <section v-if="plan" :aria-label="t('队列确认预览')" class="sheet-card delegation-preview">
        <div class="sheet-card-head">
          <strong>{{ t('队列预览') }}</strong>
          <span class="sheet-pill" data-tone="accent">{{ plan.entries.length }} {{ t('个任务 · 并发上限') }} {{ plan.concurrency }}</span>
        </div>
        <article v-for="entry in plan.entries" :key="entry.taskId" class="task-queue-preview">
          <div class="sheet-card-head">
            <strong>{{ entry.title }}</strong>
            <span class="sheet-pill">{{ entry.agentId }} · {{ entry.model || t('默认模型') }}</span>
          </div>
          <code>{{ entry.cwd }}</code>
          <p v-if="entry.dependencies.length" class="muted">{{ t('前置：') }}{{ entry.dependencies.map(title).join('、') }}</p>
          <section v-if="entry.role" class="delegation-role-box">
            <strong>{{ t('角色：') }}{{ entry.role.name }}</strong>
            <BScrollArea class="task-queue-text" :label="t('角色说明')"><pre>{{ entry.role.instructions }}</pre></BScrollArea>
            <p v-if="entry.role.capabilities?.skills.length" class="muted">Skills：{{ entry.role.capabilities.skills.join('、') }}</p>
            <p v-if="entry.role.capabilities?.mcp.length" class="muted">MCP：{{ entry.role.capabilities.mcp.join('、') }}</p>
          </section>
          <BScrollArea class="task-queue-text" :label="t('任务目标')"><pre>{{ entry.goal }}</pre></BScrollArea>
          <BScrollArea v-if="entry.plan" class="task-queue-text" :label="t('任务计划')"><pre>{{ entry.plan }}</pre></BScrollArea>
        </article>
      </section>
    </div>
    <template #footer>
      <BButton :disabled="writing" @click="close">{{ t('取消') }}</BButton>
      <BButton variant="secondary" :disabled="busy || !selected.length" @click="prepare">{{ plan || error ? t('重新检查队列') : t('检查队列') }}</BButton>
      <BButton v-if="plan" variant="primary" :disabled="busy" @click="apply">{{ t('确认启动队列') }}</BButton>
    </template>
  </BSheet>
</template>
