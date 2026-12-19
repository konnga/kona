<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import { computed, ref, watch } from 'vue'
import { BButton, BSelectButton, BSheet, BSwitch, BTextArea, BTextField } from '@buddy-ui/vue'
import { ArrowRight, Plus, Trash2 } from '@lucide/vue'
import type { AgentId, AgentInfo } from '../../../shared/protocol'
import type {
  CollaborationPreset,
  CollaborationPresetMember,
  CollaborationRole,
  WorkerContextMode,
  WorkerDeliveryMode,
  WorkerMode,
} from '../../../shared/orchestration'
import AgentIcon from './AgentIcon.vue'
import AgentSelectButton from './AgentSelectButton.vue'
import { useAppToast } from '../toast'

const props = defineProps<{
  open: boolean
  agents: AgentInfo[]
  editing?: CollaborationPreset | null
}>()
const emit = defineEmits<{
  'update:open': [boolean]
  saved: [CollaborationPreset]
}>()
const toast = useAppToast()

const name = ref('')
const description = ref('')
const leadAgentId = ref<AgentId | ''>('')
const leadModel = ref('')
const autoOrchestrationMcp = ref(true)
const deliveryMode = ref<WorkerDeliveryMode>('auto')
const contextMode = ref<WorkerContextMode>('compact')
const leadPrompt = ref('')
const members = ref<CollaborationPresetMember[]>([])
const saving = ref(false)
const error = ref('')

const deliveryOptions = liveI18n(() => ([
  { value: 'auto', label: t('自动合并回传') },
  { value: 'silent', label: t('静默交付（省 Token）') },
]))

const contextOptions = liveI18n(() => ([
  { value: 'compact', label: t('精简上下文（省 Token）') },
  { value: 'full', label: t('完整工作区上下文') },
]))

const roleOptions = liveI18n(() => ([
  { value: 'implementer', label: t('实现') },
  { value: 'reviewer', label: t('评审') },
  { value: 'researcher', label: t('调研') },
  { value: 'planner', label: t('规划') },
]))

const modeOptions = liveI18n(() => ([
  { value: 'worktree', label: t('独立 Worktree') },
  { value: 'readonly', label: t('只读分析') },
]))

const detectedAgents = computed(() =>
  props.agents.filter(a => a.supported && a.installed && a.transport !== 'application'),
)

const isEditingCustom = computed(() => Boolean(props.editing && !props.editing.builtin))

function agentName(id: string): string {
  return props.agents.find(a => a.id === id)?.name ?? id
}

function resetForm() {
  error.value = ''
  const detected = detectedAgents.value
  const fallbackLead = (detected[0]?.id ?? '') as AgentId | ''
  const fallbackWorker = (detected.find(a => a.id === 'dsh')?.id ?? detected[1]?.id ?? detected[0]?.id ?? 'codex') as AgentId
  if (props.editing) {
    name.value = props.editing.builtin ? `${props.editing.name} (${t('自定义')})` : props.editing.name
    description.value = props.editing.description
    leadAgentId.value = detected.some(a => a.id === props.editing!.leadAgentId)
      ? props.editing.leadAgentId
      : (props.editing.builtin ? (fallbackLead || props.editing.leadAgentId) : props.editing.leadAgentId)
    leadModel.value = props.editing.leadModel ?? ''
    autoOrchestrationMcp.value = props.editing.autoOrchestrationMcp
    deliveryMode.value = props.editing.deliveryMode ?? 'auto'
    contextMode.value = props.editing.contextMode ?? 'compact'
    leadPrompt.value = props.editing.leadPrompt
    members.value = props.editing.members.map(m => ({
      ...m,
      model: m.model ?? '',
      agentId: props.editing!.builtin && !detected.some(a => a.id === m.agentId) && detected.length
        ? fallbackWorker
        : m.agentId,
    }))
  } else {
    name.value = ''
    description.value = ''
    leadAgentId.value = fallbackLead
    leadModel.value = ''
    autoOrchestrationMcp.value = true
    deliveryMode.value = 'auto'
    contextMode.value = 'compact'
    leadPrompt.value = t('先阅读相关代码输出清晰实现计划，然后通过 kona_dispatch_worker 将任务派发给协作团队成员执行，完成后核对结果并向用户汇报。')
    members.value = [
      {
        role: 'implementer',
        label: t('代码实现'),
        agentId: fallbackWorker,
        model: '',
        mode: 'worktree',
        instruction: t('按主会话计划在独立 Worktree 中实现并自测，完成后汇总改动与验证结果。'),
      },
    ]
  }
}

watch([() => props.open, () => props.editing], ([open]) => {
  if (open) resetForm()
}, { immediate: true })

function addMember() {
  if (members.value.length >= 6) return
  const fallback = (detectedAgents.value[0]?.id ?? 'codex') as AgentId
  members.value.push({
    role: 'reviewer',
    label: t('代码评审'),
    agentId: fallback,
    model: '',
    mode: 'readonly',
    instruction: '',
  })
}

function removeMember(index: number) {
  if (members.value.length <= 1) return
  members.value.splice(index, 1)
}

const canSave = computed(() =>
  !saving.value &&
  Boolean(name.value.trim()) &&
  Boolean(leadAgentId.value) &&
  detectedAgents.value.length > 0 &&
  members.value.length > 0,
)

async function save() {
  if (!canSave.value || !leadAgentId.value || !window.desktop?.orchestrationSavePreset) return
  saving.value = true
  error.value = ''
  try {
    const saved = await window.desktop.orchestrationSavePreset({
      ...(isEditingCustom.value && props.editing ? { id: props.editing.id } : {}),
      name: name.value.trim(),
      description: description.value.trim(),
      leadAgentId: leadAgentId.value,
      ...(leadModel.value.trim() ? { leadModel: leadModel.value.trim() } : {}),
      autoOrchestrationMcp: autoOrchestrationMcp.value,
      deliveryMode: deliveryMode.value,
      contextMode: contextMode.value,
      leadPrompt: leadPrompt.value.trim(),
      members: members.value.map(m => ({
        role: m.role as CollaborationRole,
        label: m.label.trim() || m.role,
        agentId: m.agentId,
        ...(m.model?.trim() ? { model: m.model.trim() } : {}),
        mode: m.mode as WorkerMode,
        instruction: m.instruction.trim(),
      })),
    })
    toast.notify({ title: t('协作预设已保存'), tone: 'success', duration: 2500 })
    emit('saved', saved)
    emit('update:open', false)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('保存协作预设失败。')
  } finally {
    saving.value = false
  }
}

function close() {
  if (!saving.value) emit('update:open', false)
}
</script>

<template>
  <BSheet
    :open="open"
    :title="isEditingCustom ? t('编辑协作预设') : t('新建协作预设')"
    description=""
    side="right"
    class="capability-manager collab-preset-sheet"
    :close-on-outside="!saving"
    @update:open="!$event && close()"
  >
    <div class="preset-form">
      <p v-if="error" role="alert" class="capability-error">{{ error }}</p>

      <!-- Live team flow preview -->
      <div v-if="leadAgentId" class="preset-preview">
        <span class="preset-preview-node is-lead">
          <AgentIcon :agent="leadAgentId" />
          <span>{{ agentName(leadAgentId) }}</span>
        </span>
        <template v-for="(member, idx) in members" :key="idx">
          <ArrowRight class="preset-preview-arrow" aria-hidden="true" />
          <span class="preset-preview-node">
            <AgentIcon :agent="member.agentId" />
            <span>{{ agentName(member.agentId) }}</span>
            <small>{{ member.mode === 'worktree' ? 'WT' : t('只读') }}</small>
          </span>
        </template>
      </div>

      <!-- Section 1: Basic Info -->
      <section class="preset-section-card">
        <BTextField
          v-model="name"
          :label="t('预设名称')"
          :placeholder="t('例如：Codex 规划 → DeepSeek 实现')"
          :maxlength="80"
          :disabled="saving"
        />
        <BTextField
          v-model="description"
          :label="t('简要说明（可选）')"
          :placeholder="t('描述此组合适用的任务场景')"
          :maxlength="300"
          :disabled="saving"
        />
      </section>

      <!-- Section 2: Lead Agent -->
      <section class="preset-section-card">
        <div class="preset-section-head">
          <h4>{{ t('主控 Agent') }}</h4>
          <label class="preset-switch">
            <span>{{ t('自动挂载编排 MCP') }}</span>
            <BSwitch v-model="autoOrchestrationMcp" :label="t('自动挂载编排 MCP')" :disabled="saving" />
          </label>
        </div>

        <div class="preset-member-pair">
          <div class="preset-field">
            <span class="preset-field-label">{{ t('主控 Agent') }}</span>
            <AgentSelectButton
              v-model="leadAgentId"
              :agents="agents"
              :label="t('主控 Agent')"
              size="sm"
              :disabled="saving"
            />
          </div>
          <BTextField
            v-model="leadModel"
            :label="t('指定模型（可选）')"
            :placeholder="t('留空沿用默认模型')"
            :maxlength="240"
            :disabled="saving"
          />
        </div>

        <div class="preset-member-pair">
          <div class="preset-field">
            <span class="preset-field-label">{{ t('上下文注入') }}</span>
            <BSelectButton
              v-model="contextMode"
              size="sm"
              :label="t('上下文注入')"
              :options="contextOptions"
              :disabled="saving"
            />
          </div>
          <div class="preset-field">
            <span class="preset-field-label">{{ t('子任务回传') }}</span>
            <BSelectButton
              v-model="deliveryMode"
              size="sm"
              :label="t('子任务回传')"
              :options="deliveryOptions"
              :disabled="saving"
            />
          </div>
        </div>

        <BTextArea
          v-model="leadPrompt"
          :label="t('主控协作指令')"
          :placeholder="t('说明主控 Agent 如何规划并派发给下方成员…')"
          :rows="3"
          :maxlength="4000"
          :disabled="saving"
        />
      </section>

      <!-- Section 3: Worker Members -->
      <section class="preset-members-section">
        <div class="preset-section-head">
          <h4>{{ t('协作子 Agent（{0}）', { 0: members.length }) }}</h4>
          <BButton v-if="members.length < 6" size="sm" variant="ghost" :disabled="saving || !detectedAgents.length" @click="addMember">
            <Plus aria-hidden="true" />{{ t('添加成员') }}
          </BButton>
        </div>

        <div class="preset-members">
          <div v-for="(member, index) in members" :key="index" class="preset-member-card">
            <div class="preset-member-top">
              <span class="preset-member-index">#{{ index + 1 }}</span>
              <BTextField
                v-model="member.label"
                :label="t('成员名称')"
                hidden-label
                :placeholder="t('角色名称，如：代码实现')"
                :maxlength="60"
                :disabled="saving"
              />
              <BButton
                v-if="members.length > 1"
                size="sm"
                variant="ghost"
                icon-only
                :aria-label="t('移除成员')"
                :disabled="saving"
                @click="removeMember(index)"
              >
                <Trash2 aria-hidden="true" />
              </BButton>
            </div>

            <div class="preset-member-pair">
              <div class="preset-field">
                <span class="preset-field-label">{{ t('执行 Agent') }}</span>
                <AgentSelectButton
                  v-model="member.agentId"
                  :agents="agents"
                  :label="t('执行 Agent')"
                  size="sm"
                  :disabled="saving"
                />
              </div>
              <BTextField
                :model-value="member.model ?? ''"
                :label="t('指定模型（可选）')"
                :placeholder="t('留空沿用默认模型')"
                :maxlength="240"
                :disabled="saving"
                @update:model-value="member.model = $event"
              />
            </div>

            <div class="preset-member-pair">
              <div class="preset-field">
                <span class="preset-field-label">{{ t('角色') }}</span>
                <BSelectButton
                  v-model="member.role"
                  size="sm"
                  :label="t('角色')"
                  :options="roleOptions"
                  :disabled="saving"
                />
              </div>
              <div class="preset-field">
                <span class="preset-field-label">{{ t('协作模式') }}</span>
                <BSelectButton
                  v-model="member.mode"
                  size="sm"
                  :label="t('协作模式')"
                  :options="modeOptions"
                  :disabled="saving"
                />
              </div>
            </div>

            <BTextArea
              v-model="member.instruction"
              :label="t('职责说明')"
              hidden-label
              :placeholder="t('说明该成员的职责与验收要求（可选）')"
              :rows="2"
              :maxlength="2000"
              :disabled="saving"
            />
          </div>
        </div>
      </section>
    </div>

    <template #footer>
      <BButton variant="ghost" size="sm" :disabled="saving" @click="close">{{ t('取消') }}</BButton>
      <BButton variant="primary" size="sm" :loading="saving" :disabled="!canSave" @click="save">
        {{ t('保存预设') }}
      </BButton>
    </template>
  </BSheet>
</template>

<style scoped>
.preset-form {
  display: grid;
  gap: 14px;
  min-width: 0;
}
.preset-preview {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 9px 12px;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-control);
  background: var(--au-surface-muted);
}
.preset-preview-node {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border: 1px solid var(--au-line);
  border-radius: 999px;
  background: var(--au-surface);
  color: var(--au-text);
  font-size: 12px;
  font-weight: 500;
}
.preset-preview-node.is-lead {
  border-color: color-mix(in srgb, var(--au-accent) 40%, var(--au-line));
  background: var(--au-selection-surface);
}
.preset-preview-node small {
  color: var(--au-text-tertiary);
  font-size: 10.5px;
  font-weight: 400;
}
.preset-preview-node :deep(.agent-icon),
.preset-preview-node :deep(.agent-icon-fallback) {
  --au-icon-size: 14px;
  width: 14px;
  height: 14px;
  flex: none;
}
.preset-preview-arrow {
  width: 12px;
  height: 12px;
  color: var(--au-text-tertiary);
  flex: none;
}
.preset-section-card {
  display: grid;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-control);
  background: var(--au-bg);
  min-width: 0;
}
.preset-members-section {
  display: grid;
  gap: 8px;
  min-width: 0;
}
.preset-section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.preset-section-head h4 {
  margin: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--au-text);
}
.preset-switch {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--au-text-secondary);
}
.preset-members {
  display: grid;
  gap: 10px;
}
.preset-member-card {
  display: grid;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-control);
  background: var(--au-bg);
  min-width: 0;
}
.preset-member-top {
  display: flex;
  align-items: center;
  gap: 8px;
}
.preset-member-index {
  flex: none;
  display: inline-grid;
  place-items: center;
  min-width: 24px;
  height: 24px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--au-surface-muted);
  color: var(--au-text-secondary);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.preset-member-top > :nth-child(2) {
  flex: 1;
  min-width: 0;
}
.preset-member-agent-field,
.preset-field {
  display: grid;
  gap: 4px;
  min-width: 0;
}
.preset-field-label {
  font-size: 11.5px;
  color: var(--au-text-secondary);
}
.preset-member-pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
@media (max-width: 480px) {
  .preset-member-pair {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
