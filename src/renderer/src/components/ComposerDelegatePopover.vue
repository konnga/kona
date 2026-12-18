<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import { computed, nextTick, ref, watch } from 'vue'
import { BButton, BPopover, BTextArea, BTextField } from '@buddy-ui/vue'
import { Check, Copy, Eye, GitBranch, Play, Users, X } from '@lucide/vue'
import type { AgentId, Session, Snapshot } from '../../../shared/protocol'
import type { WorkerMode } from '../../../shared/orchestration'
import { agentCanStart } from '../../../shared/agent-setup'
import AgentIcon from './AgentIcon.vue'
import { useAppMessage } from '../message'

const props = defineProps<{
  session: Session
  snapshot: Snapshot
  available: boolean
  disabled?: boolean
}>()

const emit = defineEmits<{
  dispatched: []
}>()

const message = useAppMessage()
const open = ref(false)
const agentId = ref<AgentId>('codex')
const mode = ref<WorkerMode>('readonly')
const title = ref('')
const goal = ref('')
const dispatching = ref(false)
const error = ref('')
const mcpCopied = ref(false)
const goalInput = ref<InstanceType<typeof BTextArea>>()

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

watch(readyAgents, list => {
  if (list.length && !list.some(a => a.id === agentId.value)) {
    agentId.value = list[0]!.id
  }
}, { immediate: true })

watch(() => props.session.id, () => {
  open.value = false
  error.value = ''
})

const canSubmit = computed(() =>
  props.available && !props.disabled && !dispatching.value && Boolean(goal.value.trim()) && readyAgents.value.length > 0,
)

function openPanel(preferredAgentId?: AgentId) {
  error.value = ''
  if (preferredAgentId && readyAgents.value.some(a => a.id === preferredAgentId)) {
    agentId.value = preferredAgentId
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
  if (canSubmit.value) void submit()
}

async function submit() {
  if (!window.desktop?.orchestrationDispatch || !canSubmit.value) return
  dispatching.value = true
  error.value = ''
  try {
    const worker = await window.desktop.orchestrationDispatch({
      parentSessionId: props.session.id,
      agentId: agentId.value,
      title: title.value.trim(),
      goal: goal.value.trim(),
      mode: mode.value,
    })
    open.value = false
    title.value = ''
    goal.value = ''
    message.success(t('已派发子 Agent「{0}」，完成后将自动回传', { 0: worker.title }), { duration: 3200 })
    emit('dispatched')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('派发子 Agent 失败。')
  } finally {
    dispatching.value = false
  }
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
    :label="t('委派子 Agent')"
    side="top"
    align="start"
    :width="440"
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
        :aria-label="t('派发子 Agent')"
        :data-composer-hint="t('委派子 Agent（只读分析 / 独立 Worktree）')"
      >
        <Users aria-hidden="true" />
        {{ t('委派') }}
      </BButton>
    </template>

    <div class="delegate-panel" @keydown="onKeydown">
      <header class="delegate-head">
        <div class="delegate-head-title">
          <Users class="delegate-head-icon" aria-hidden="true" />
          <h3>{{ t('委派子 Agent') }}</h3>
        </div>
        <BButton variant="ghost" size="sm" icon-only :aria-label="t('关闭委派面板')" @click="open = false">
          <X aria-hidden="true" />
        </BButton>
      </header>

      <div class="delegate-body">
        <p v-if="error" role="alert" class="inspection-error delegate-error">{{ error }}</p>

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
    </div>
  </BPopover>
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

.delegate-section {
  display: grid;
  gap: 6px;
}

.delegate-section-label {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--au-text-secondary);
}

.delegate-agents {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.delegate-agent-pill {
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

.delegate-agent-pill:hover:not(:disabled) {
  color: var(--au-text);
  border-color: var(--au-control-hover-border);
}

.delegate-agent-pill[data-selected] {
  border-color: var(--au-accent);
  background: var(--au-selection-surface);
  color: var(--au-text);
}

.delegate-agent-pill:focus-visible {
  outline: 2px solid var(--au-focus);
  outline-offset: 1px;
}

.delegate-agent-pill :deep(.agent-icon),
.delegate-agent-pill :deep(.agent-icon-fallback) {
  --au-icon-size: 14px;
  width: 14px;
  height: 14px;
  flex: none;
}

.delegate-empty {
  margin: 0;
  font-size: 12px;
}

.delegate-fields {
  display: grid;
  gap: 8px;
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
