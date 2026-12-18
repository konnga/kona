<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import ActionButton from './ActionButton.vue'
import { computed, nextTick, ref, watch } from 'vue'
import { Ellipsis, Folder, GitBranch, ListTodo, Maximize2, Minimize2, Settings2, Shapes, UserRound, X } from '@lucide/vue'
import { BButton, BPopover, BSelectButton, BSheet, BSwitch, BTextArea, BTextField } from '@buddy-ui/vue'
import type { AgentId, HistoryMode, Snapshot } from '../../../shared/protocol'
import type { Task } from '../../../shared/tasks'
import type { ExecutionDefaults, PresetSelection, TaskTemplate } from '../../../shared/task-presets'
import type { AgentModel } from '../../../shared/agent-models'
import { agentCanStart, agentSetupStep } from '../../../shared/agent-setup'
import { NATIVE_HISTORY_AGENTS } from '../../../shared/native-history'
import AgentIcon from './AgentIcon.vue'
import AgentSetupPanel from './AgentSetupPanel.vue'
import ModelPicker from './ModelPicker.vue'
import TaskPresetPicker from './TaskPresetPicker.vue'
import { platformSettingsState } from '../platform-governance'

const props = defineProps<{ snapshot: Snapshot; available: boolean; projectId: string }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ created: [task: Task, execute: boolean]; dismissed: [] }>()
const title = ref(''), goal = ref(''), plan = ref(''), projectId = ref('')
const agentId = ref<AgentId>('codex'), model = ref(''), historyMode = ref<HistoryMode>('native')
const workspace = ref('current'), presets = ref<PresetSelection>({ role: null, template: null })
const modelCatalog = ref<{ context: string; models: AgentModel[] } | null>(null)
const busy = ref(false), error = ref(''), createdTitle = ref('')
const createMore = ref(false), expanded = ref(false), optionsOpen = ref(false), setupOpen = ref(false)
type Panel = '' | 'plan' | 'presets' | 'settings'
const panel = ref<Panel>('')
const panelLabels = liveI18n(() => ({ plan: t('计划'), presets: t('角色与模板'), settings: t('执行设置') }))
const goalInput = ref<InstanceType<typeof BTextArea>>()
const planInput = ref<InstanceType<typeof BTextArea>>()
const panelElement = ref<HTMLElement>()
const optionsButton = ref<InstanceType<typeof ActionButton>>()
const availableAgents = computed(() => {
  const disabled = new Set(platformSettingsState.value.disabledAgents)
  const visible = props.snapshot.agents.filter(agent => agent.supported && !disabled.has(agent.id))
  const list = visible.length ? visible : props.snapshot.agents.filter(agent => agent.supported)
  return [...list].sort((a, b) => Number(b.installed) - Number(a.installed))
})
const agentOptions = computed(() => {
  const list = availableAgents.value.some(agent => agent.id === agentId.value)
    ? availableAgents.value
    : [...availableAgents.value, ...props.snapshot.agents.filter(agent => agent.id === agentId.value)]
  return list.map(agent => ({
    value: agent.id,
    label: agent.name + (!agentCanStart(agent) ? ` · ${agentSetupStep(agent).label}` : ''),
  }))
})
const selectedAgent = computed(() => props.snapshot.agents.find(agent => agent.id === agentId.value))
const suggestedTitle = computed(() => goal.value.trim().split('\n')[0]?.slice(0, 80) ?? '')
const canCreate = computed(() => props.available && !busy.value && !!goal.value.trim() && props.snapshot.projects.some(project => project.id === projectId.value) && agentCanStart(selectedAgent.value))
let submitted = false
let movingFocus = false

watch(open, value => {
  if (!value) return
  title.value = ''; goal.value = ''; plan.value = ''; error.value = ''; createdTitle.value = ''
  presets.value = { role: null, template: null }
  projectId.value = props.snapshot.projects.some(project => project.id === props.projectId) ? props.projectId : props.snapshot.projects[0]?.id ?? ''
  agentId.value = availableAgents.value.find(agentCanStart)?.id ?? availableAgents.value[0]?.id ?? 'codex'
  model.value = ''; modelCatalog.value = null; historyMode.value = 'native'; workspace.value = 'current'
  createMore.value = false; expanded.value = false; panel.value = ''; optionsOpen.value = false; submitted = false
})
watch([agentId, projectId], () => { model.value = ''; modelCatalog.value = null })
watch(goal, () => { createdTitle.value = '' })

async function applyDefaults(value: ExecutionDefaults) {
  agentId.value = value.agentId; historyMode.value = value.historyMode
  await nextTick()
  model.value = value.model
}
async function applyTemplate(value: TaskTemplate) {
  title.value = value.title; goal.value = value.goal; plan.value = value.plan
  workspace.value = value.isolated ? 'isolated' : 'current'
  await applyDefaults(value)
}
async function showPanel(value: Panel) {
  movingFocus = optionsOpen.value
  optionsOpen.value = false
  panel.value = value
  await nextTick()
  panelElement.value?.scrollIntoView({ block: 'nearest' })
  if (value === 'plan') planInput.value?.focus()
  else panelElement.value?.focus({ preventScroll: true })
}
function closePanel() { panel.value = ''; optionsButton.value?.focus({ preventScroll: true }) }
function restoreOptionsFocus(event: Event) { if (movingFocus) event.preventDefault(); movingFocus = false }
function openSetup() { optionsOpen.value = false; setupOpen.value = true }
function focusGoal(event: Event) { event.preventDefault(); void nextTick(() => goalInput.value?.focus()) }
function restoreFocus(event: Event) { event.preventDefault(); if (!submitted) emit('dismissed') }
function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat || optionsOpen.value || setupOpen.value) return
  if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return
  event.preventDefault()
  if (canCreate.value) void create()
}
async function create(execute = false) {
  if (!canCreate.value || !window.desktop) return
  busy.value = true; error.value = ''; createdTitle.value = ''
  try {
    const task = await window.desktop.createTask({
      projectId: projectId.value, agentId: agentId.value, title: title.value.trim() || suggestedTitle.value,
      goal: goal.value, plan: plan.value, model: model.value, isolated: workspace.value === 'isolated',
      historyMode: NATIVE_HISTORY_AGENTS.includes(agentId.value) ? historyMode.value : 'local',
      presets: { role: presets.value.role ? { ...presets.value.role } : null, template: presets.value.template ? { ...presets.value.template } : null },
    })
    if (createMore.value && !execute) {
      title.value = ''; goal.value = ''; plan.value = ''; presets.value = { role: null, template: null }; panel.value = ''
      await nextTick()
      createdTitle.value = task.title
    } else {
      submitted = true; open.value = false
      emit('created', task, execute)
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('任务创建失败，请重试。')
  } finally {
    busy.value = false
    if (open.value && !error.value) { await nextTick(); goalInput.value?.focus() }
  }
}
</script>

<template>
  <BSheet :open="open" :title="t('新建任务')" description="" class="task-create-sheet" :class="{ 'task-create-expanded': expanded }" :close-on-outside="false" @update:open="value => { if (!busy) open = value }" @open-auto-focus="focusGoal" @close-auto-focus="restoreFocus" @escape-key-down="busy && $event.preventDefault()" @keydown="onKeydown">
    <div class="task-create-body">
      <div class="task-create-title"><BTextField v-model="title" :label="t('任务名称')" hidden-label :placeholder="suggestedTitle || t('任务标题')" :maxlength="200" :disabled="busy" /></div>
      <div class="task-create-goal"><BTextArea ref="goalInput" v-model="goal" :label="t('目标与验收要求')" hidden-label :placeholder="t('描述目标与验收要求…')" :rows="5" :auto-resize="false" :maxlength="20000" :disabled="busy" /></div>
      <section v-if="panel" ref="panelElement" class="task-create-panel" :aria-label="panelLabels[panel]" tabindex="-1">
        <header><h3>{{ panelLabels[panel] }}</h3><ActionButton size="sm" variant="ghost" icon-only :label="t('收起选项')" @click="closePanel"><X aria-hidden="true" /></ActionButton></header>
        <BTextArea v-if="panel === 'plan'" ref="planInput" v-model="plan" :label="t('计划')" hidden-label :placeholder="t('按步骤说明如何完成')" :rows="3" :maxlength="20000" :disabled="busy" />
        <TaskPresetPicker v-else-if="panel === 'presets'" v-model="presets" :snapshot="snapshot" :project-id="projectId" :active="open" :disabled="busy" @template="applyTemplate" @defaults="applyDefaults" />
        <div v-else class="task-form">
          <ModelPicker v-model="model" v-model:catalog="modelCatalog" :agent="selectedAgent" :project-id="projectId" :disabled="busy" />
          <BSelectButton v-if="NATIVE_HISTORY_AGENTS.includes(agentId)" v-model="historyMode" :label="t('历史保存')" :disabled="busy" :options="[{ value: 'native', label: t('由 Agent 保存') }, { value: 'local', label: t('同时保留 Kona 运行记录') }]" />
          <BButton v-if="selectedAgent" class="task-create-account" variant="ghost" :disabled="busy" @click="openSetup"><UserRound aria-hidden="true" />{{ t('连接与账号') }}</BButton>
        </div>
      </section>
    </div>
    <template #footer>
      <ActionButton class="task-create-expand" variant="ghost" icon-only :label="expanded ? t('还原弹窗') : t('放大弹窗')" :hint="expanded ? t('还原') : t('放大')" @click="expanded = !expanded"><Minimize2 v-if="expanded" aria-hidden="true" /><Maximize2 v-else aria-hidden="true" /></ActionButton>
      <div class="task-create-context">
        <div class="task-create-properties">
          <div class="task-create-property"><Folder aria-hidden="true" /><BSelectButton v-model="projectId" :label="t('任务所属项目')" :options="snapshot.projects.map(project => ({ value: project.id, label: project.name }))" :disabled="busy" /></div>
          <div class="task-create-property"><AgentIcon :agent="agentId" /><BSelectButton v-model="agentId" :label="t('执行 Agent')" :options="agentOptions" :disabled="busy" /></div>
          <div class="task-create-property"><GitBranch aria-hidden="true" /><BSelectButton v-model="workspace" :label="t('执行位置')" :options="[{ value: 'current', label: t('当前目录') }, { value: 'isolated', label: t('独立副本') }]" :disabled="busy" /></div>
          <BPopover v-model:open="optionsOpen" :label="t('任务选项')" side="top" align="start" :width="208" :show-close="false" @close-auto-focus="restoreOptionsFocus">
            <template #trigger><ActionButton ref="optionsButton" variant="ghost" icon-only :label="t('更多选项')" :disabled="busy"><Ellipsis aria-hidden="true" /></ActionButton></template>
            <div class="task-create-options">
              <BButton variant="ghost" @click="showPanel('plan')"><ListTodo aria-hidden="true" />{{ t('计划') }}<span v-if="plan.trim()" class="task-create-option-dot" aria-hidden="true" /></BButton>
              <BButton variant="ghost" @click="showPanel('presets')"><Shapes aria-hidden="true" />{{ t('角色与模板') }}<span v-if="presets.role || presets.template" class="task-create-option-dot" aria-hidden="true" /></BButton>
              <BButton variant="ghost" @click="showPanel('settings')"><Settings2 aria-hidden="true" />{{ t('执行设置') }}</BButton>
            </div>
          </BPopover>
          <BButton v-if="plan.trim() && panel !== 'plan'" variant="ghost" size="sm" class="task-create-applied" @click="showPanel('plan')">{{ t('已添加计划') }}</BButton>
          <BButton v-if="(presets.role || presets.template) && panel !== 'presets'" variant="ghost" size="sm" class="task-create-applied" @click="showPanel('presets')">{{ t('已应用') }}{{ presets.role ? t('角色') : t('模板') }}</BButton>
        </div>
        <p v-if="workspace === 'isolated'" class="task-create-hint">{{ t('从 Git 当前提交创建独立副本，不包含未提交改动。') }}</p>
        <div v-if="selectedAgent && !agentCanStart(selectedAgent)" class="agent-setup-prompt"><span>{{ agentSetupStep(selectedAgent).label }}</span><BButton size="sm" :disabled="busy" @click="openSetup">{{ agentSetupStep(selectedAgent).action }}</BButton></div>
        <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
        <p v-else-if="createdTitle" role="status" class="task-create-hint">{{ t('已创建「') }}{{ createdTitle }}」</p>
      </div>
      <div class="task-create-actions">
        <label class="task-create-more"><BSwitch v-model="createMore" :label="t('创建更多')" :disabled="busy" /><span>{{ t('创建更多') }}</span></label>
        <div class="task-create-submit">
          <ActionButton :label="t('创建任务')" shortcut="createTask" :disabled="!canCreate" @click="create()">{{ t('创建任务') }}</ActionButton>
          <BButton variant="primary" :disabled="!canCreate" @click="create(true)">{{ busy ? t('正在创建…') : t('开始执行') }}</BButton>
        </div>
      </div>
    </template>
  </BSheet>
  <AgentSetupPanel v-model:open="setupOpen" :agent="selectedAgent" :available="available" />
</template>
