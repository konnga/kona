<script setup lang="ts">
import { t } from '../i18n'
import { computed, nextTick, onUnmounted, reactive, ref, watch } from 'vue'
import { GitMerge } from '@lucide/vue'
import { BButton, BDisclosureGroup, BSelectButton, BSheet, BSpinner, BTextArea, BTextField, BScrollArea } from '@buddy-ui/vue'
import { useAppToast } from '../toast'
import type { AgentId, HistoryMode, Snapshot } from '../../../shared/protocol'
import type { Task } from '../../../shared/tasks'
import { sessionActive, TASK_LABELS } from '../../../shared/tasks'
import type { DelegatePlan, DelegationDetail, TaskResultPlan } from '../../../shared/delegations'
import { NATIVE_HISTORY_AGENTS } from '../../../shared/native-history'
import ModelPicker from './ModelPicker.vue'
import AgentSelectButton from './AgentSelectButton.vue'
import TaskPresetPicker from './TaskPresetPicker.vue'
import type { PresetSelection, ExecutionDefaults, TaskTemplate } from '../../../shared/task-presets'
import TaskQueuePanel from './TaskQueuePanel.vue'
import type { AgentModel } from '../../../shared/agent-models'
const props = defineProps<{ task: Task; detail: DelegationDetail; snapshot: Snapshot; available: boolean }>()
const emit = defineEmits<{ changed: []; openSession: [id: string]; execute: [task: Task]; feedback: [value: { sessionId: string; text: string }] }>()
const presets = ref<PresetSelection>({ role: null, template: null })
const createOpen = ref(false), returnOpen = ref(false), title = ref(''), goal = ref(''), planText = ref(''), agentId = ref<AgentId>('codex'), model = ref(''), historyMode = ref<HistoryMode>('native'), summary = ref('')
const plan = ref<DelegatePlan | null>(null), resultPlan = ref<TaskResultPlan | null>(null), busy = ref(false), writing = ref(false), error = ref(''), notice = ref(''), settings = ref(false), modelCatalog = ref<{ context: string; models: AgentModel[] } | null>(null)
const toast = useAppToast()
const integrating = reactive<Record<string, boolean>>({})
const childTokens = reactive<Record<string, number>>({})

async function loadChildMetrics() {
  if (!window.desktop?.sessionMetrics) return
  for (const child of props.detail.children) {
    const sid = child.task.currentSessionId
    if (!sid) continue
    void window.desktop.sessionMetrics(sid, false).then(m => {
      if (m.usage.tokens) childTokens[sid] = m.usage.tokens.total
    }).catch(() => {})
  }
}

async function integrateChild(childTaskId: string, mode: 'cherry-pick' | 'merge') {
  if (!window.desktop?.platformIntegrateSubtask || integrating[childTaskId]) return
  integrating[childTaskId] = true
  error.value = ''
  notice.value = ''
  try {
    const res = await window.desktop.platformIntegrateSubtask(props.task.id, childTaskId, mode)
    notice.value = res.message
    toast.notify({
      title: res.status === 'merged' ? t('子任务代码已集成到父分支') : res.status === 'conflicts' ? t('集成产生冲突，请在变更面板解决') : t('无新增提交可集成'),
      description: res.message,
      tone: res.status === 'merged' ? 'success' : 'info',
      duration: 6000,
    })
    emit('changed')
  } catch (cause) {
    error.value = failure(cause)
  } finally {
    integrating[childTaskId] = false
  }
}

watch(() => props.detail.children.map(c => c.task.currentSessionId).join(','), () => { void loadChildMetrics() }, { immediate: true })
const agents = computed(() => props.snapshot.agents.filter(agent => agent.supported && agent.installed && agent.accountConnected !== false)), agent = computed(() => agents.value.find(agent => agent.id === agentId.value))
const active = computed(() => props.snapshot.sessions.some(session => props.task.sessionIds.includes(session.id) && sessionActive(session.state)))
const disabled = computed(() => !props.available || busy.value || active.value)
let generation = 0, planOwner = '', opener: HTMLElement | null = null
function failure(value: unknown) { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('子任务操作失败。') }
function focus(event: Event) { if (opener?.isConnected) { event.preventDefault(); opener.focus() } }
async function discard() { const a = plan.value, b = resultPlan.value, id = planOwner; plan.value = null; resultPlan.value = null; if (a) await window.desktop!.discardDelegation(id, a.id).catch(() => {}); if (b) await window.desktop!.discardTaskResult(id, b.id).catch(() => {}) }
function invalidate() { generation++; void discard(); error.value = ''; notice.value = '' }
function openCreate() { invalidate(); presets.value = { role: null, template: null }; title.value = ''; goal.value = ''; planText.value = ''; agentId.value = agents.value[0]?.id ?? 'codex'; model.value = ''; historyMode.value = 'native'; opener = document.activeElement as HTMLElement; createOpen.value = true }
async function applyDefaults(value: ExecutionDefaults) { agentId.value = value.agentId; historyMode.value = value.historyMode; await nextTick(); model.value = value.model }
async function applyTemplate(value: TaskTemplate) { title.value = value.title; goal.value = value.goal; planText.value = value.plan; await applyDefaults(value) }
function openReturn() { invalidate(); summary.value = props.detail.result?.summary ?? ''; opener = document.activeElement as HTMLElement; returnOpen.value = true }
function close() { if (writing.value) return; invalidate(); createOpen.value = false; returnOpen.value = false }
async function prepare(kind: 'create' | 'return') {
  if (disabled.value) return
  await discard(); const seq = ++generation, id = props.task.id, revision = props.task.revision; planOwner = id; busy.value = true; error.value = ''
  try {
    if (kind === 'create') {
      const value = await window.desktop!.prepareDelegation(id, revision, { presets: { role: presets.value.role ? { ...presets.value.role } : null, template: presets.value.template ? { ...presets.value.template } : null }, title: title.value, goal: goal.value, plan: planText.value, agentId: agentId.value, model: model.value, historyMode: NATIVE_HISTORY_AGENTS.includes(agentId.value) ? historyMode.value : 'local' })
      if (seq !== generation) { await window.desktop!.discardDelegation(id, value.id); return }; plan.value = value
    } else {
      const value = await window.desktop!.prepareTaskResult(id, revision, summary.value)
      if (seq !== generation) { await window.desktop!.discardTaskResult(id, value.id); return }; resultPlan.value = value
    }
  } catch (value) { if (seq === generation) error.value = failure(value) }
  finally { busy.value = false }
}
async function apply(kind: 'create' | 'return') {
  if (disabled.value) return
  const a = plan.value, b = resultPlan.value, id = planOwner; if (kind === 'create' ? !a : !b) return
  busy.value = true; writing.value = true; error.value = ''; plan.value = null; resultPlan.value = null
  try {
    if (kind === 'create') { await window.desktop!.applyDelegation(id, a!.id); createOpen.value = false; notice.value = t('子任务已创建，可打开执行。') }
    else { await window.desktop!.applyTaskResult(id, b!.id); returnOpen.value = false; notice.value = t('结果已回传到父任务。') }
    emit('changed')
  } catch (value) { error.value = failure(value) }
  finally { busy.value = false; writing.value = false }
}
async function feedback(childId: string) {
  if (disabled.value) return
  busy.value = true; error.value = ''
  try { emit('feedback', await window.desktop!.taskResultFeedback(props.task.id, childId)) } catch (value) { error.value = failure(value) } finally { busy.value = false }
}
function activity(task: Task) { const sessions = props.snapshot.sessions.filter(s => task.sessionIds.includes(s.id)); return sessions.some(s => s.state === 'awaiting') ? t('等待确认') : sessions.some(s => sessionActive(s.state)) ? t('正在执行') : task.latestRun?.status === 'failed' ? t('运行失败') : task.latestRun?.status === 'cancelled' ? t('已停止') : TASK_LABELS[task.status] }
watch([title, goal, planText, agentId, model, historyMode, summary, presets], () => { if (!writing.value) invalidate() })
watch(() => props.task.id, close)
onUnmounted(() => { generation++; void discard() })
</script>
<template>
  <section class="task-delegation" :aria-label="t('子任务协作')">
    <p v-if="error && !createOpen && !returnOpen" class="inspection-error" role="alert">{{ error }}</p><p v-if="notice" role="status">{{ notice }}</p>
    <template v-if="detail.parent"><div class="delegation-heading"><BButton variant="ghost" @click="emit('openSession', detail.parent.currentSessionId)">{{ t('父任务：') }}{{ detail.parent.title }}</BButton><BButton v-if="task.status === 'accepted'" :disabled="disabled || detail.parent.status === 'accepted'" @click="openReturn">{{ t('回传结果') }}</BButton></div><p v-if="detail.result" class="muted">{{ detail.result.childRevision === task.revision && task.status === 'accepted' ? t('已回传；引用前会重新核对文件。') : t('子任务已变化，需要重新验收并回传。') }}</p></template>
    <template v-else>
      <div class="delegation-heading"><h3>{{ t('子任务') }}<span v-if="detail.children.length"> · {{ detail.children.length }}</span></h3><BButton size="sm" v-if="task.status !== 'accepted'" :disabled="disabled || !agents.length || detail.children.length >= 16" @click="openCreate">{{ t('分派子任务') }}</BButton></div>
      <TaskQueuePanel v-if="detail.children.length" :parent="task" :children="detail.children" :snapshot="snapshot" :available="available" @changed="emit('changed')" @open-session="emit('openSession', $event)" />
      <article v-for="child in detail.children" :key="child.task.id" class="delegation-child" :aria-label="t('子任务 {0}', { 0: child.task.title })">
        <div class="delegation-heading"><BButton variant="ghost" @click="emit('openSession', child.task.currentSessionId)">{{ child.task.title }}</BButton><span>{{ activity(child.task) }}</span></div>
        <code>{{ snapshot.sessions.find(s => s.id === child.task.currentSessionId)?.agentId }}<template v-if="childTokens[child.task.currentSessionId]"> · {{ childTokens[child.task.currentSessionId]!.toLocaleString() }} tokens</template> · {{ snapshot.sessions.find(s => s.id === child.task.currentSessionId)?.cwd }}</code>
        <p v-if="child.stale" class="git-notice">{{ t('结果已过期，需重新回传。') }}</p><p v-else-if="child.result">{{ child.result.summary }}</p>
        <div class="task-actions">
          <BButton v-if="child.task.status === 'todo'" :disabled="disabled" @click="emit('execute', child.task)">{{ t('执行子任务') }}</BButton>
          <BButton v-if="child.result" :disabled="disabled || child.stale || task.status === 'accepted'" @click="feedback(child.task.id)">{{ t('检查并加入父任务草稿') }}</BButton>
          <BButton v-if="child.task.status === 'accepted' && task.status !== 'accepted'" size="sm" variant="ghost" :disabled="disabled || Boolean(integrating[child.task.id])" @click="integrateChild(child.task.id, 'cherry-pick')"><GitMerge aria-hidden="true" />{{ t('Cherry-pick 到父分支') }}</BButton>
          <BButton v-if="child.task.status === 'accepted' && task.status !== 'accepted'" size="sm" variant="ghost" :disabled="disabled || Boolean(integrating[child.task.id])" @click="integrateChild(child.task.id, 'merge')">{{ t('Merge 分支') }}</BButton>
        </div>
      </article>
    </template>
  </section>
  <BSheet :open="createOpen" :title="t('分派子任务')" description="" side="right" class="delegation-sheet" @update:open="!$event && close()" @close-auto-focus="focus">
    <div class="delegation-form">
      <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
      <section class="sheet-card">
        <TaskPresetPicker v-model="presets" :snapshot="snapshot" :project-id="task.projectId" :active="createOpen" :disabled="busy" @template="applyTemplate" @defaults="applyDefaults" />
        <BTextField v-model="title" :label="t('子任务名称')" :disabled="busy" :maxlength="200" />
        <BTextArea v-model="goal" :label="t('子任务目标与验收要求')" :disabled="busy" :maxlength="20000" />
        <BTextArea v-model="planText" :label="t('子任务计划')" :disabled="busy" :maxlength="20000" />
        <AgentSelectButton v-model="agentId" :agents="agents" :label="t('子任务 Agent')" :disabled="busy" />
        <p v-if="!agent" role="status" class="muted">{{ t('所选 Agent 尚未就绪，请完成配置或选择其他 Agent。') }}</p>
        <BDisclosureGroup v-model:open="settings" :label="t('执行设置')" variant="plain">
          <div class="delegation-form">
            <ModelPicker v-model="model" v-model:catalog="modelCatalog" :agent="agent" :project-id="task.projectId" :disabled="busy" />
            <BSelectButton v-if="NATIVE_HISTORY_AGENTS.includes(agentId)" v-model="historyMode" :label="t('子任务历史')" :options="[{ value: 'native', label: t('由 Agent 保存') }, { value: 'local', label: t('同时保留 Kona 运行记录') }]" :disabled="busy" />
          </div>
        </BDisclosureGroup>
      </section>
      <div v-if="busy" class="git-remote-loading"><BSpinner :label="writing ? t('创建独立工作副本') : t('检查分派')" size="sm" /></div>
      <section v-if="plan" :aria-label="t('分派确认预览')" class="sheet-card delegation-preview">
        <strong>{{ plan.parentTitle }} → {{ plan.input.title }}</strong>
        <section v-if="plan.presets.role" class="delegation-role-box">
          <strong>{{ t('角色：') }}{{ plan.presets.role.name }}</strong>
          <pre class="preset-copy">{{ plan.presets.role.instructions }}</pre>
          <p v-if="plan.presets.role.capabilities?.skills.length" class="muted">Skills：{{ plan.presets.role.capabilities.skills.join('、') }}</p>
          <p v-if="plan.presets.role.capabilities?.mcp.length" class="muted">MCP：{{ plan.presets.role.capabilities.mcp.join('、') }}</p>
        </section>
        <dl class="sheet-kv-grid">
          <div class="sheet-kv-wide"><dt>{{ t('来源目录') }}</dt><dd><code>{{ plan.source }}</code></dd></div>
          <div><dt>{{ t('基准提交') }}</dt><dd><code class="history-oid-chip">{{ plan.baseCommit.slice(0, 12) }}</code></dd></div>
          <div><dt>{{ t('新建分支') }}</dt><dd><code class="history-oid-chip">{{ plan.branch }}</code></dd></div>
          <div class="sheet-kv-wide"><dt>{{ t('独立工作副本') }}</dt><dd><code>{{ plan.destination }}</code></dd></div>
        </dl>
        <p v-if="plan.excludedFiles" class="git-remote-banner">{{ t('父目录有') }} {{ plan.excludedFiles }} {{ t('个未提交文件，不包含在子任务中。') }}</p>
        <p class="muted">{{ t('确认后创建待开始的子任务，点击执行才会运行 Agent。') }}</p>
      </section>
    </div>
    <template #footer>
      <BButton :disabled="writing" @click="close">{{ t('取消') }}</BButton>
      <BButton variant="secondary" :disabled="disabled || !title.trim() || !goal.trim() || !agent" @click="prepare('create')">{{ plan || error ? t('重新检查分派') : t('检查分派') }}</BButton>
      <BButton v-if="plan" variant="primary" :disabled="disabled" @click="apply('create')">{{ t('确认分派') }}</BButton>
    </template>
  </BSheet>
  <BSheet :open="returnOpen" :title="t('回传子任务结果')" description="" side="right" class="delegation-sheet" @update:open="!$event && close()" @close-auto-focus="focus">
    <div class="delegation-form">
      <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
      <section class="sheet-card">
        <BTextArea v-model="summary" :label="t('结果摘要')" :placeholder="t('说明完成内容、验证结果和仍需父任务处理的事项')" :maxlength="4000" :rows="5" :disabled="busy" />
      </section>
      <div v-if="busy" class="git-remote-loading"><BSpinner :label="writing ? t('保存回传结果') : t('核对验收与文件')" size="sm" /></div>
      <section v-if="resultPlan" :aria-label="t('结果确认预览')" class="sheet-card delegation-preview">
        <div class="sheet-card-head">
          <strong>{{ t('回传到') }} {{ resultPlan.parentTitle }}</strong>
          <span class="sheet-pill" data-tone="accent">{{ resultPlan.result.committedCount }} {{ t('条提交 ·') }} {{ resultPlan.result.files.length }} {{ t('个文件') }}</span>
        </div>
        <p>{{ resultPlan.result.summary }}</p>
        <dl class="sheet-kv-grid">
          <div class="sheet-kv-wide"><dt>{{ t('工作目录') }}</dt><dd><code>{{ resultPlan.result.cwd }}</code></dd></div>
          <div class="sheet-kv-wide"><dt>{{ t('HEAD 提交') }}</dt><dd><code>{{ resultPlan.result.head }}</code></dd></div>
        </dl>
        <BScrollArea class="delegation-files" :label="t('涉及的文件')">
          <code v-for="file in resultPlan.result.files" :key="file.path">{{ file.status }} {{ file.path }}</code>
        </BScrollArea>
        <p class="muted">{{ t('保存结果引用后，由父任务核对并处理；文件尚未合并。') }}</p>
      </section>
    </div>
    <template #footer>
      <BButton :disabled="writing" @click="close">{{ t('取消') }}</BButton>
      <BButton variant="secondary" :disabled="disabled || !summary.trim()" @click="prepare('return')">{{ resultPlan || error ? t('重新检查结果') : t('检查结果') }}</BButton>
      <BButton v-if="resultPlan" variant="primary" :disabled="disabled" @click="apply('return')">{{ t('确认回传') }}</BButton>
    </template>
  </BSheet>
</template>
