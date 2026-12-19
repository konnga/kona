<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import { computed, nextTick, ref, watch } from 'vue'
import { BButton, BCheckbox, BPopover, BScrollArea, BSegmentedControl, BTextArea, BTextField } from '@buddy-ui/vue'
import { ArrowRight, Check, Copy, Eye, GitBranch, Pencil, Play, Plus, Sparkles, Trash2, Users, X } from '@lucide/vue'
import type { AgentId, Session, Snapshot } from '../../../shared/protocol'
import type {
  CollaborationPreset,
  CollaborationPresetMember,
  WorkerMode,
} from '../../../shared/orchestration'
import { agentCanStart } from '../../../shared/agent-setup'
import AgentIcon from './AgentIcon.vue'
import CollaborationPresetSheet from './CollaborationPresetSheet.vue'
import { useAppMessage } from '../message'

const props = defineProps<{
  session: Session | null
  projectId: string
  snapshot: Snapshot
  available: boolean
  disabled?: boolean
}>()

const emit = defineEmits<{
  dispatched: []
  launched: [sessionId: string]
}>()

const message = useAppMessage()
const open = ref(false)
const tab = ref<'single' | 'presets'>('single')
const agentId = ref<AgentId>('codex')
const modelOverride = ref('')
const mode = ref<WorkerMode>('readonly')
const compactContext = ref(true)
const silentDelivery = ref(true)
const title = ref('')
const goal = ref('')
const dispatching = ref(false)
const error = ref('')
const mcpCopied = ref(false)
const goalInput = ref<InstanceType<typeof BTextArea>>()

const presets = ref<CollaborationPreset[]>([])
const activeSessionPreset = ref<CollaborationPreset | null>(null)
const selectedPresetId = ref('')
const presetGoal = ref('')
const launchingPreset = ref(false)
const presetSheetOpen = ref(false)
const editingPreset = ref<CollaborationPreset | null>(null)

const tabOptions = liveI18n(() => ([
  { value: 'single', label: t('单次委派') },
  { value: 'presets', label: t('协作预设') },
]))

const MODES: ReadonlyArray<{
  value: WorkerMode
  label: string
  hint: string
}> = liveI18n(() => ([
  { value: 'readonly', label: t('只读分析'), hint: t('审阅排查，不修改文件') },
  { value: 'worktree', label: t('独立 Worktree'), hint: t('隔离分支并行改代码') },
]))

const readyAgents = computed(() =>
  props.snapshot.agents.filter(a => a.supported && a.transport !== 'application' && agentCanStart(a)),
)
const readyAgentSet = computed(() => new Set(readyAgents.value.map(a => a.id)))

const selectedPreset = computed(() =>
  presets.value.find(p => p.id === selectedPresetId.value) ?? presets.value[0] ?? null,
)

const canLaunchSelectedPreset = computed(() => {
  const preset = selectedPreset.value
  if (!preset || !props.projectId || !props.available || props.disabled || launchingPreset.value) return false
  if (!presetGoal.value.trim()) return false
  return readyAgentSet.value.has(preset.leadAgentId)
})

const effectiveTab = computed(() => (props.session ? tab.value : 'presets'))

function agentName(id: AgentId): string {
  return props.snapshot.agents.find(a => a.id === id)?.name ?? id
}

async function loadPresets() {
  if (!window.desktop?.orchestrationPresets) return
  try {
    presets.value = await window.desktop.orchestrationPresets()
    if (!selectedPresetId.value || !presets.value.some(p => p.id === selectedPresetId.value)) {
      selectedPresetId.value = presets.value[0]?.id ?? ''
    }
    if (props.session?.id && window.desktop.orchestrationSessionPreset) {
      activeSessionPreset.value = await window.desktop.orchestrationSessionPreset(props.session.id)
    } else {
      activeSessionPreset.value = null
    }
  } catch {
    // Keep previous state on transient errors.
  }
}

watch(readyAgents, list => {
  if (list.length && !list.some(a => a.id === agentId.value)) {
    agentId.value = list[0]!.id
  }
}, { immediate: true })

watch(() => props.session?.id, () => {
  open.value = false
  error.value = ''
  tab.value = props.session ? 'single' : 'presets'
})

watch(open, value => {
  if (value) {
    error.value = ''
    if (!props.session) tab.value = 'presets'
    void loadPresets()
  }
})

const canSubmit = computed(() =>
  Boolean(props.session) &&
  props.available &&
  !props.disabled &&
  !dispatching.value &&
  Boolean(goal.value.trim()) &&
  readyAgents.value.length > 0,
)

function openPanel(preferredAgentId?: AgentId) {
  error.value = ''
  if (props.session) {
    tab.value = 'single'
    if (preferredAgentId && readyAgents.value.some(a => a.id === preferredAgentId)) {
      agentId.value = preferredAgentId
    }
  } else {
    tab.value = 'presets'
  }
  open.value = true
}

function focusGoal(event: Event) {
  event.preventDefault()
  void nextTick(() => goalInput.value?.focus())
}

function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat) return
  if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return
  event.preventDefault()
  if (effectiveTab.value === 'single' && canSubmit.value) void submit()
  else if (effectiveTab.value === 'presets' && canLaunchSelectedPreset.value) void launchPreset()
}

function applyMemberToSingle(member: CollaborationPresetMember) {
  if (readyAgentSet.value.has(member.agentId)) agentId.value = member.agentId
  modelOverride.value = member.model ?? ''
  mode.value = member.mode
  title.value = member.label
  if (member.instruction) goal.value = member.instruction
  tab.value = 'single'
  void nextTick(() => goalInput.value?.focus())
}

async function submit() {
  if (!props.session || !window.desktop?.orchestrationDispatch || !canSubmit.value) return
  dispatching.value = true
  error.value = ''
  try {
    const worker = await window.desktop.orchestrationDispatch({
      parentSessionId: props.session.id,
      agentId: agentId.value,
      ...(modelOverride.value.trim() ? { model: modelOverride.value.trim() } : {}),
      title: title.value.trim(),
      goal: goal.value.trim(),
      mode: mode.value,
      deliveryMode: silentDelivery.value ? 'silent' : 'auto',
      contextMode: compactContext.value ? 'compact' : 'full',
    })
    open.value = false
    title.value = ''
    goal.value = ''
    modelOverride.value = ''
    message.success(
      silentDelivery.value
        ? t('已派发子 Agent「{0}」（静默省流模式）', { 0: worker.title })
        : t('已派发子 Agent「{0}」，完成后将自动回传', { 0: worker.title }),
      { duration: 3200 },
    )
    emit('dispatched')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('派发子 Agent 失败。')
  } finally {
    dispatching.value = false
  }
}

async function launchPreset() {
  const preset = selectedPreset.value
  if (!preset || !canLaunchSelectedPreset.value || !window.desktop?.orchestrationLaunchPreset) return
  launchingPreset.value = true
  error.value = ''
  try {
    const launched = await window.desktop.orchestrationLaunchPreset({
      projectId: props.projectId,
      presetId: preset.id,
      goal: presetGoal.value.trim(),
    })
    open.value = false
    presetGoal.value = ''
    message.success(t('已启动协作预设「{0}」', { 0: preset.name }), { duration: 3200 })
    emit('launched', launched.session.id)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('启动协作预设失败。')
  } finally {
    launchingPreset.value = false
  }
}

function openCreatePreset() {
  editingPreset.value = null
  open.value = false
  presetSheetOpen.value = true
}

function openEditPreset(preset: CollaborationPreset) {
  editingPreset.value = preset
  open.value = false
  presetSheetOpen.value = true
}

async function removePreset(preset: CollaborationPreset) {
  if (preset.builtin || !window.desktop?.orchestrationDeletePreset) return
  try {
    await window.desktop.orchestrationDeletePreset(preset.id)
    message.success(t('已删除协作预设'), { duration: 2400 })
    await loadPresets()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('删除协作预设失败。')
  }
}

function onPresetSaved(saved: CollaborationPreset) {
  selectedPresetId.value = saved.id
  void loadPresets()
}

async function copyMcpConfig() {
  if (!window.desktop?.orchestrationMcpConfig) return
  try {
    const cfg = await window.desktop.orchestrationMcpConfig()
    const snippet = JSON.stringify({ mcpServers: { 'kona-orchestration': cfg } }, null, 2)
    await navigator.clipboard.writeText(snippet)
    mcpCopied.value = true
    setTimeout(() => { mcpCopied.value = false }, 1800)
    message.success(t('已复制 Kona 编排 MCP 配置'), { duration: 2800 })
  } catch {
    message.error(t('无法访问剪贴板'), { duration: 3000 })
  }
}

defineExpose({ open: openPanel })
</script>

<template>
  <BPopover
    v-model:open="open"
    :label="session ? t('委派与协作预设') : t('协作预设')"
    side="top"
    align="start"
    :width="472"
    :show-close="false"
    class="delegate-popover"
    @open-auto-focus="focusGoal"
  >
    <template #trigger>
      <BButton
        variant="ghost"
        size="sm"
        class="delegate-trigger"
        :data-active="open || undefined"
        :disabled="disabled || !available"
        :aria-label="session ? t('派发子 Agent') : t('协作预设')"
        :data-composer-hint="session ? t('委派子 Agent / 协作预设') : t('使用多 Agent 协作预设启动会话')"
      >
        <Users aria-hidden="true" />
        {{ session ? t('委派') : t('协作') }}
      </BButton>
    </template>

    <div class="delegate-panel" @keydown="onKeydown">
      <header class="delegate-head">
        <div class="delegate-head-title">
          <Users class="delegate-head-icon" aria-hidden="true" />
          <h3>{{ session ? t('多 Agent 协作') : t('协作预设') }}</h3>
        </div>
        <div class="delegate-head-right">
          <BSegmentedControl
            v-if="session"
            v-model="tab"
            :label="t('协作模式')"
            :options="tabOptions"
          />
          <BButton variant="ghost" size="sm" icon-only :aria-label="t('关闭委派面板')" @click="open = false">
            <X aria-hidden="true" />
          </BButton>
        </div>
      </header>

      <p v-if="error" role="alert" class="inspection-error delegate-error">{{ error }}</p>

      <!-- Tab 1: Single worker dispatch -->
      <template v-if="effectiveTab === 'single'">
        <div class="delegate-body">
          <div v-if="activeSessionPreset?.members.length" class="delegate-section">
            <span class="delegate-section-label">{{ t('当前预设成员（点选快填）') }}</span>
            <div class="delegate-quick-members">
              <button
                v-for="(member, idx) in activeSessionPreset.members"
                :key="idx"
                type="button"
                class="delegate-member-chip"
                @click="applyMemberToSingle(member)"
              >
                <AgentIcon :agent="member.agentId" />
                <span>{{ member.label }}</span>
                <small>{{ member.mode === 'worktree' ? 'Worktree' : t('只读') }}</small>
              </button>
            </div>
          </div>

          <div class="delegate-modes" role="radiogroup" :aria-label="t('协作模式')">
            <button
              v-for="item in MODES"
              :key="item.value"
              type="button"
              role="radio"
              class="delegate-mode-card"
              :aria-checked="mode === item.value"
              :data-selected="mode === item.value || undefined"
              :disabled="dispatching"
              @click="mode = item.value"
            >
              <span class="delegate-mode-badge" aria-hidden="true">
                <Eye v-if="item.value === 'readonly'" />
                <GitBranch v-else />
              </span>
              <span class="delegate-mode-copy">
                <strong>{{ item.label }}</strong>
                <span>{{ item.hint }}</span>
              </span>
              <Check v-if="mode === item.value" class="delegate-mode-check" aria-hidden="true" />
            </button>
          </div>

          <div class="delegate-section">
            <span class="delegate-section-label">{{ t('执行 Agent') }}</span>
            <div v-if="readyAgents.length" class="delegate-agents" role="radiogroup" :aria-label="t('选择子 Agent')">
              <button
                v-for="agent in readyAgents"
                :key="agent.id"
                type="button"
                role="radio"
                class="delegate-agent-pill"
                :aria-checked="agentId === agent.id"
                :data-selected="agentId === agent.id || undefined"
                :disabled="dispatching"
                @click="agentId = agent.id"
              >
                <AgentIcon :agent="agent.id" />
                <span>{{ agent.name }}</span>
              </button>
            </div>
            <p v-else class="muted delegate-empty">{{ t('暂无可用的本机 Agent，请先在设置中检测或配置。') }}</p>
          </div>

          <div class="delegate-fields">
            <BTextField
              v-model="title"
              :label="t('任务标题')"
              hidden-label
              :placeholder="t('标题（可选，如：排查认证竞态）')"
              :maxlength="120"
              :disabled="dispatching"
            />
            <BTextArea
              ref="goalInput"
              v-model="goal"
              :label="t('子任务目标与边界')"
              hidden-label
              :placeholder="t('说明目标、涉及文件或验收标准…')"
              :rows="4"
              :disabled="dispatching"
            />
          </div>

          <div class="delegate-saving-opts">
            <BCheckbox v-model="compactContext" size="sm" :label="t('精简上下文（省 Token）')" :disabled="dispatching" />
            <BCheckbox v-model="silentDelivery" size="sm" :label="t('静默交付，不自动唤醒主 Agent')" :disabled="dispatching" />
          </div>
        </div>

        <footer class="delegate-footer">
          <button
            type="button"
            class="delegate-mcp-btn"
            :title="t('复制内置编排 MCP 配置，供主 Agent 自主调起子 Agent')"
            @click="copyMcpConfig"
          >
            <Check v-if="mcpCopied" aria-hidden="true" />
            <Copy v-else aria-hidden="true" />
            <span>{{ mcpCopied ? t('已复制 MCP 配置') : t('复制编排 MCP') }}</span>
          </button>

          <div class="delegate-footer-actions">
            <BButton variant="ghost" size="sm" :disabled="dispatching" @click="open = false">{{ t('取消') }}</BButton>
            <BButton
              variant="primary"
              size="sm"
              :loading="dispatching"
              :disabled="!canSubmit"
              @click="submit"
            >
              <Play v-if="!dispatching" aria-hidden="true" />
              {{ dispatching ? t('派发中…') : t('派发运行') }}
            </BButton>
          </div>
        </footer>
      </template>

      <!-- Tab 2: Collaboration Presets -->
      <template v-else>
        <div class="delegate-body">
          <BScrollArea class="preset-list-scroll" :label="t('协作预设')">
          <div class="preset-list">
            <div
              v-for="preset in presets"
              :key="preset.id"
              class="preset-card"
              :data-selected="selectedPreset?.id === preset.id || undefined"
              @click="selectedPresetId = preset.id"
            >
              <div class="preset-card-head">
                <strong>{{ preset.name }}</strong>
                <div class="preset-card-actions" @click.stop>
                  <button
                    type="button"
                    class="preset-icon-btn"
                    :title="preset.builtin ? t('基于此预设新建自定义组合') : t('编辑预设')"
                    @click="openEditPreset(preset)"
                  >
                    <Pencil aria-hidden="true" />
                  </button>
                  <button
                    v-if="!preset.builtin"
                    type="button"
                    class="preset-icon-btn is-danger"
                    :title="t('删除预设')"
                    @click="removePreset(preset)"
                  >
                    <Trash2 aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div class="preset-flow">
                <span class="preset-flow-node" :data-unready="!readyAgentSet.has(preset.leadAgentId) || undefined">
                  <AgentIcon :agent="preset.leadAgentId" />
                  <span>{{ agentName(preset.leadAgentId) }}</span>
                </span>
                <template v-for="(member, idx) in preset.members" :key="idx">
                  <ArrowRight class="preset-flow-arrow" aria-hidden="true" />
                  <span class="preset-flow-node" :data-unready="!readyAgentSet.has(member.agentId) || undefined">
                    <AgentIcon :agent="member.agentId" />
                    <span>{{ agentName(member.agentId) }}</span>
                    <small>{{ member.mode === 'worktree' ? 'WT' : t('只读') }}</small>
                  </span>
                </template>
              </div>
              <p v-if="preset.description" class="preset-card-desc">{{ preset.description }}</p>
            </div>
          </div>
          </BScrollArea>

          <div v-if="selectedPreset && session" class="preset-quick-dispatch">
            <span class="delegate-section-label">{{ t('在当前会话快速派发成员') }}</span>
            <div class="delegate-quick-members">
              <button
                v-for="(member, idx) in selectedPreset.members"
                :key="idx"
                type="button"
                class="delegate-member-chip"
                @click="applyMemberToSingle(member)"
              >
                <AgentIcon :agent="member.agentId" />
                <span>{{ member.label }}</span>
                <small>{{ member.mode === 'worktree' ? 'Worktree' : t('只读') }}</small>
              </button>
            </div>
          </div>

          <div v-if="selectedPreset" class="delegate-fields">
            <BTextArea
              ref="goalInput"
              v-model="presetGoal"
              :label="t('协作任务目标')"
              hidden-label
              :placeholder="t('输入任务需求，将按预设自动启动主控会话并挂载编排 MCP…')"
              :rows="3"
              :disabled="launchingPreset"
            />
            <p v-if="!readyAgentSet.has(selectedPreset.leadAgentId)" class="muted delegate-empty">
              {{ t('主控 Agent（{0}）当前未就绪，请先在设置中安装或登录，或点击编辑切换主控。', { 0: agentName(selectedPreset.leadAgentId) }) }}
            </p>
          </div>
        </div>

        <footer class="delegate-footer">
          <button type="button" class="delegate-mcp-btn" @click="openCreatePreset">
            <Plus aria-hidden="true" />
            <span>{{ t('新建预设') }}</span>
          </button>

          <div class="delegate-footer-actions">
            <BButton variant="ghost" size="sm" :disabled="launchingPreset" @click="open = false">{{ t('取消') }}</BButton>
            <BButton
              variant="primary"
              size="sm"
              :loading="launchingPreset"
              :disabled="!canLaunchSelectedPreset"
              @click="launchPreset"
            >
              <Sparkles v-if="!launchingPreset" aria-hidden="true" />
              {{ launchingPreset ? t('启动中…') : t('启动协作') }}
            </BButton>
          </div>
        </footer>
      </template>
    </div>
  </BPopover>

  <CollaborationPresetSheet
    v-model:open="presetSheetOpen"
    :agents="snapshot.agents"
    :editing="editingPreset"
    @saved="onPresetSaved"
  />
</template>

<style scoped>
.delegate-trigger[data-active] {
  color: var(--au-text);
  background: var(--au-selection-surface);
}

.delegate-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.delegate-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.delegate-head-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.delegate-head-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.delegate-head-icon {
  width: 15px;
  height: 15px;
  color: var(--au-text-secondary);
  flex: none;
}

.delegate-head h3 {
  margin: 0;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--au-text);
  white-space: nowrap;
}

.delegate-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.delegate-error {
  margin: 0;
  font-size: 12.5px;
}

.delegate-modes {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.delegate-mode-card {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 9px 10px;
  border: 1px solid var(--au-line);
  border-radius: 10px;
  background: var(--au-bg);
  color: var(--au-text);
  text-align: left;
  font-family: inherit;
  cursor: pointer;
  transition: border-color 140ms ease, background-color 140ms ease;
}

.delegate-mode-card:hover:not(:disabled) {
  border-color: var(--au-control-hover-border);
}

.delegate-mode-card[data-selected] {
  border-color: var(--au-accent);
  background: var(--au-selection-surface);
}

.delegate-mode-card:focus-visible {
  outline: 2px solid var(--au-focus);
  outline-offset: 1px;
}

.delegate-mode-badge {
  display: inline-grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 7px;
  background: var(--au-surface-muted);
  color: var(--au-text-secondary);
  flex: none;
}

.delegate-mode-card[data-selected] .delegate-mode-badge {
  background: color-mix(in srgb, var(--au-accent) 16%, transparent);
  color: var(--au-accent);
}

.delegate-mode-badge svg {
  width: 13px;
  height: 13px;
}

.delegate-mode-copy {
  display: grid;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.delegate-mode-copy strong {
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--au-text);
  white-space: nowrap;
}

.delegate-mode-copy span {
  font-size: 11px;
  line-height: 1.35;
  color: var(--au-text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.delegate-mode-check {
  width: 13px;
  height: 13px;
  color: var(--au-accent);
  flex: none;
  margin-top: 2px;
}

.delegate-section,
.preset-quick-dispatch {
  display: grid;
  gap: 6px;
}

.delegate-section-label {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--au-text-secondary);
}

.delegate-agents,
.delegate-quick-members {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.delegate-agent-pill,
.delegate-member-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 10px;
  border: 1px solid var(--au-line);
  border-radius: 999px;
  background: var(--au-bg);
  color: var(--au-text-secondary);
  font-size: 12.5px;
  font-weight: 500;
  font-family: inherit;
  cursor: pointer;
  transition: border-color 140ms ease, background-color 140ms ease, color 140ms ease;
}

.delegate-member-chip {
  height: 27px;
  padding: 0 9px;
  font-size: 12px;
  color: var(--au-text);
}

.delegate-member-chip small {
  color: var(--au-text-tertiary);
  font-size: 11px;
}

.delegate-agent-pill:hover:not(:disabled),
.delegate-member-chip:hover {
  color: var(--au-text);
  border-color: var(--au-control-hover-border);
  background: var(--au-surface-muted);
}

.delegate-agent-pill[data-selected] {
  border-color: var(--au-accent);
  background: var(--au-selection-surface);
  color: var(--au-text);
}

.delegate-agent-pill:focus-visible,
.delegate-member-chip:focus-visible {
  outline: 2px solid var(--au-focus);
  outline-offset: 1px;
}

.delegate-agent-pill :deep(.agent-icon),
.delegate-agent-pill :deep(.agent-icon-fallback),
.delegate-member-chip :deep(.agent-icon),
.delegate-member-chip :deep(.agent-icon-fallback),
.preset-flow-node :deep(.agent-icon),
.preset-flow-node :deep(.agent-icon-fallback) {
  --au-icon-size: 14px;
  width: 14px;
  height: 14px;
  flex: none;
}

.preset-list-scroll {
  max-height: 220px;
}

.preset-list {
  display: grid;
  gap: 6px;
}

.preset-card {
  display: grid;
  gap: 5px;
  padding: 9px 10px;
  border: 1px solid var(--au-line);
  border-radius: 10px;
  background: var(--au-bg);
  cursor: pointer;
  transition: border-color 140ms ease, background-color 140ms ease;
}

.preset-card:hover {
  border-color: var(--au-control-hover-border);
}

.preset-card[data-selected] {
  border-color: var(--au-accent);
  background: var(--au-selection-surface);
}

.preset-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.preset-card-head strong {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--au-text);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.preset-card-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex: none;
}

.preset-icon-btn {
  display: inline-grid;
  place-items: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--au-text-tertiary);
  cursor: pointer;
}

.preset-icon-btn:hover {
  background: var(--au-surface-muted);
  color: var(--au-text);
}

.preset-icon-btn.is-danger:hover {
  color: var(--au-danger);
}

.preset-icon-btn svg {
  width: 12px;
  height: 12px;
}

.preset-flow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}

.preset-flow-node {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--au-surface);
  border: 1px solid var(--au-line);
  font-size: 11.5px;
  color: var(--au-text);
}

.preset-flow-node[data-unready] {
  opacity: 0.55;
}

.preset-flow-node small {
  color: var(--au-text-tertiary);
  font-size: 10.5px;
}

.preset-flow-arrow {
  width: 11px;
  height: 11px;
  color: var(--au-text-tertiary);
  flex: none;
}

.preset-card-desc {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.4;
  color: var(--au-text-secondary);
}

.delegate-empty {
  margin: 0;
  font-size: 12px;
}

.delegate-fields {
  display: grid;
  gap: 8px;
}

.delegate-saving-opts {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
}

.delegate-saving-opts :deep(.au-choice) {
  min-height: 24px;
  padding: 2px 0;
  font-size: 12px;
  color: var(--au-text-secondary);
}

.delegate-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 10px;
  border-top: 1px solid var(--au-line);
}

.delegate-mcp-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 6px;
  margin-left: -6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--au-text-secondary);
  font-size: 12px;
  font-family: inherit;
  cursor: pointer;
  transition: color 140ms ease, background-color 140ms ease;
}

.delegate-mcp-btn:hover {
  color: var(--au-text);
  background: var(--au-surface-muted);
}

.delegate-mcp-btn:focus-visible {
  outline: 2px solid var(--au-focus);
  outline-offset: 1px;
}

.delegate-mcp-btn svg {
  width: 13px;
  height: 13px;
  flex: none;
}

.delegate-footer-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}

@media (max-width: 480px) {
  .delegate-modes {
    grid-template-columns: minmax(0, 1fr);
  }
  .delegate-footer {
    flex-wrap: wrap;
  }
  .delegate-footer-actions {
    margin-left: auto;
  }
}
</style>
