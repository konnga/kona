<script setup lang="ts">
import { t } from '../i18n'
import { computed, ref, watch } from 'vue'
import { BButton, BCheckbox, BSelectButton, BSheet, BTextArea, BTextField } from '@buddy-ui/vue'
import type { AgentId, HistoryMode, Snapshot } from '../../../shared/protocol'
import type { AgentRole, TaskTemplate, TaskPresets } from '../../../shared/task-presets'
import { NATIVE_HISTORY_AGENTS } from '../../../shared/native-history'
import AgentIcon from './AgentIcon.vue'
const props = defineProps<{ open: boolean; snapshot: Snapshot; projectId: string; available: boolean }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; changed: [] }>()
const data = ref<TaskPresets>({ roles: [], templates: [] }), kind = ref<'role' | 'template'>('role'), id = ref('new'), revision = ref<number | null>(null), archived = ref(false), name = ref(''), instructions = ref(''), title = ref(''), goal = ref(''), plan = ref(''), agentId = ref<AgentId>('codex'), model = ref(''), historyMode = ref<HistoryMode>('native'), isolated = ref(false), roleId = ref('none')
const skillNames=ref(''),mcpNames=ref('')
const busy = ref(false), error = ref(''), baseline = ref(''), discardClose = ref(false)
const options = computed(() => kind.value === 'role' ? data.value.roles : data.value.templates)
const agentById = computed(() => new Map(props.snapshot.agents.map(a => [a.id, a])))
const detectedAgents = computed(() => {
  const list = props.snapshot.agents.filter(a => a.supported && a.installed && a.transport !== 'application')
  if (agentId.value && !list.some(a => a.id === agentId.value)) {
    const saved = agentById.value.get(agentId.value)
    if (saved) return [saved, ...list]
  }
  return list
})
const fields = () => JSON.stringify([kind.value, name.value, instructions.value, skillNames.value, mcpNames.value, title.value, goal.value, plan.value, agentId.value, model.value, historyMode.value, isolated.value, roleId.value])
const dirty = computed(() => fields() !== baseline.value)
const disabled = computed(() => busy.value || !props.available || archived.value)
let opener: HTMLElement | null = null
function failure(cause: unknown) { return cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('角色或模板操作失败。') }
function focus(event: Event) { if (opener?.isConnected) { event.preventDefault(); opener.focus() } }
async function refresh() { data.value = await window.desktop!.taskPresets() }
function fill(value?: AgentRole | TaskTemplate) {
  id.value = value?.id ?? 'new'; revision.value = value?.revision ?? null; archived.value = value?.archived ?? false; name.value = value?.name ?? ''; instructions.value = value && 'instructions' in value ? value.instructions : ''; title.value = value && 'title' in value ? value.title : ''; goal.value = value && 'goal' in value ? value.goal : ''; plan.value = value && 'plan' in value ? value.plan : ''
  agentId.value = value?.agentId ?? props.snapshot.agents.find(a => a.installed && a.supported)?.id ?? 'codex'; model.value = value?.model ?? ''; historyMode.value = value?.historyMode ?? 'native'; isolated.value = value && 'isolated' in value ? value.isolated : false; roleId.value = value && 'roleId' in value ? value.roleId ?? 'none' : 'none'
  skillNames.value = value && 'instructions' in value ? value.capabilities?.skills.join('\n') ?? '' : ''; mcpNames.value = value && 'instructions' in value ? value.capabilities?.mcp.join('\n') ?? '' : ''
  baseline.value = fields(); discardClose.value = false; error.value = ''
}
function choose(next: string) { if (dirty.value) { error.value = t('当前有未保存修改，请先保存或取消编辑。'); return }; fill(options.value.find(v => v.id === next)) }
function changeKind(next: 'role' | 'template') { if (dirty.value) { error.value = t('当前有未保存修改，请先保存或取消编辑。'); return }; kind.value = next; fill() }
function selectAgent(value: string) { agentId.value = value as AgentId; model.value = ''; if (!NATIVE_HISTORY_AGENTS.includes(agentId.value)) historyMode.value = 'local' }
async function save() {
  if (disabled.value) return; busy.value = true; error.value = ''
  try {
    const defaults = { name: name.value, agentId: agentId.value, model: model.value, historyMode: historyMode.value }, key = id.value === 'new' ? null : id.value
    const value = kind.value === 'role' ? await window.desktop!.saveAgentRole(key, revision.value, { ...defaults, instructions: instructions.value, capabilities: {skills:skillNames.value.split('\n').map(s=>s.trim()).filter(Boolean),mcp:mcpNames.value.split('\n').map(s=>s.trim()).filter(Boolean)} }) : await window.desktop!.saveTaskTemplate(key, revision.value, { ...defaults, title: title.value, goal: goal.value, plan: plan.value, isolated: isolated.value, roleId: roleId.value === 'none' ? null : roleId.value })
    await refresh(); fill(value); emit('changed')
  } catch (cause) { error.value = failure(cause) } finally { busy.value = false }
}
async function archive() {
  if (busy.value || dirty.value || id.value === 'new' || !revision.value) return; busy.value = true
  try { await window.desktop!.archiveTaskPreset(kind.value, id.value, revision.value, !archived.value); await refresh(); fill(options.value.find(v => v.id === id.value)); emit('changed') } catch (cause) { error.value = failure(cause) } finally { busy.value = false }
}
async function cancelEdit() { busy.value = true; try { await refresh(); fill(options.value.find(v => v.id === id.value)) } catch (cause) { error.value = failure(cause) } finally { busy.value = false } }
function close() { if (busy.value) return; if (dirty.value) { discardClose.value = true; return }; emit('update:open', false) }
watch(() => props.open, async value => { if (value) { opener = document.activeElement as HTMLElement; busy.value = true; try { await refresh(); fill() } catch (cause) { error.value = failure(cause) } finally { busy.value = false } } })
</script>
<template>
  <BSheet :open="open" :title="t('角色与模板')" description="" side="right" class="preset-library" @update:open="!$event && close()" @close-auto-focus="focus">
    <div class="preset-form">
      <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
      <div class="preset-top-bar">
        <div class="sheet-segmented" role="group" :aria-label="t('预设类型')">
          <BButton variant="ghost" size="sm" :aria-pressed="kind === 'role'" :disabled="busy" @click="changeKind('role')">{{ t('Agent 角色') }}</BButton>
          <BButton variant="ghost" size="sm" :aria-pressed="kind === 'template'" :disabled="busy" @click="changeKind('template')">{{ t('任务模板') }}</BButton>
        </div>
        <BSelectButton class="preset-existing-select" :model-value="id" :label="kind === 'role' ? t('已保存角色') : t('已保存模板')" :options="[{ value: 'new', label: kind === 'role' ? t('新建角色') : t('新建模板') }, ...options.map(v => ({ value: v.id, label: v.name + (v.archived ? t('（已归档）') : '') }))]" :disabled="busy" @update:model-value="choose" />
      </div>
      <section class="sheet-card">
        <BTextField v-model="name" :label="kind === 'role' ? t('角色名称') : t('模板名称')" :maxlength="100" :disabled="disabled" />
        <BTextArea v-if="kind === 'role'" v-model="instructions" :label="t('职责与工作约定')" :rows="6" :max-rows="12" :maxlength="12000" :disabled="disabled" />
        <template v-else>
          <BTextField v-model="title" :label="t('默认任务名称')" :maxlength="200" :disabled="disabled" />
          <BTextArea v-model="goal" :label="t('默认目标与验收要求')" :rows="4" :maxlength="20000" :disabled="disabled" />
          <BTextArea v-model="plan" :label="t('默认计划')" :maxlength="20000" :disabled="disabled" />
          <div class="preset-field">
            <span class="preset-field-label">{{ t('默认角色') }}</span>
            <BSelectButton v-model="roleId" :label="t('默认角色')" :options="[{ value: 'none', label: t('不使用角色') }, ...data.roles.filter(r => !r.archived || r.id === roleId).map(r => ({ value: r.id, label: r.name + (r.archived ? t('（已归档）') : '') }))]" :disabled="disabled" />
          </div>
        </template>
      </section>
      <section v-if="kind === 'role'" class="sheet-card">
        <div class="preset-fields-row">
          <BTextArea v-model="skillNames" :label="t('所需 Skills（每行一个名称）')" :disabled="disabled" />
          <BTextArea v-model="mcpNames" :label="t('所需 MCP（每行一个名称）')" :disabled="disabled" />
        </div>
        <p class="muted">{{ t('创建任务时固定引用；执行前检查配置候选，不自动启用或授予权限。') }}</p>
      </section>
      <section class="sheet-card">
        <div class="preset-fields-row">
          <div class="preset-field">
            <span class="preset-field-label">{{ t('默认 Agent') }}</span>
            <BSelectButton :model-value="agentId" :label="t('默认 Agent')" :options="detectedAgents.map(a => ({ value: a.id, label: a.name }))" :disabled="disabled || !detectedAgents.length" @update:model-value="selectAgent">
              <template #value="{ option, placeholder }">
                <AgentIcon v-if="option" :agent="option.value" class="task-prop-agent-icon" />
                <span :data-placeholder="!option || undefined">{{ option?.label ?? placeholder }}</span>
              </template>
              <template #option="{ option }">
                <AgentIcon :agent="option.value" class="task-prop-agent-icon" />
                <span class="task-prop-option-label">{{ option.label }}</span>
                <span v-if="agentById.get(option.value as AgentId) && (!agentById.get(option.value as AgentId)!.installed || !agentById.get(option.value as AgentId)!.supported)" class="task-prop-option-note">{{ t('未就绪') }}</span>
              </template>
            </BSelectButton>
          </div>
          <BTextField v-model="model" :label="t('默认模型')" :placeholder="t('留空沿用 Agent 默认模型')" :maxlength="4096" :disabled="disabled" />
        </div>
        <div class="preset-field">
          <span class="preset-field-label">{{ t('默认历史保存') }}</span>
          <BSelectButton v-model="historyMode" :label="t('默认历史保存')" :options="[{ value: 'local', label: t('同时保留 Kona 运行记录') }, ...(NATIVE_HISTORY_AGENTS.includes(agentId) ? [{ value: 'native', label: t('由 Agent 保存') }] : [])]" :disabled="disabled" />
        </div>
        <BCheckbox v-if="kind === 'template'" v-model="isolated" :label="t('新任务默认使用独立工作副本')" :disabled="disabled" />
        <p class="muted">{{ kind === 'role' ? t('职责作为普通任务输入，工具权限仍由 Agent 审批。') : t('载入模板会填写任务表单，创建与执行仍需分别操作。') }}{{ t('修改只影响之后创建的任务。') }}</p>
      </section>
      <p v-if="discardClose" role="alert" class="git-remote-banner">{{ t('有未保存修改，关闭前请保存或确认放弃。') }}</p>
    </div>
    <template #footer>
      <div class="preset-footer-left">
        <BButton v-if="id !== 'new'" variant="ghost" :disabled="busy || dirty || !available" @click="archive">{{ archived ? t('恢复归档') : t('归档') }}</BButton>
        <BButton v-if="dirty" variant="ghost" :disabled="busy" @click="cancelEdit">{{ t('取消编辑') }}</BButton>
      </div>
      <div class="preset-footer-right">
        <BButton v-if="discardClose" variant="danger" :disabled="busy" @click="emit('update:open', false)">{{ t('放弃修改并关闭') }}</BButton>
        <BButton :disabled="busy" @click="close">{{ t('关闭') }}</BButton>
        <BButton variant="primary" :disabled="disabled || !name.trim() || (kind === 'role' ? !instructions.trim() : !title.trim() || !goal.trim())" @click="save">{{ kind === 'role' ? t('保存角色') : t('保存模板') }}</BButton>
      </div>
    </template>
  </BSheet>
</template>
