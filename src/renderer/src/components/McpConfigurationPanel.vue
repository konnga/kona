<script setup lang="ts">
import type { WorkspaceContext } from '../../../shared/workspace'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { BButton, BSheet, BSpinner } from '@buddy-ui/vue'
import type { Session } from '../../../shared/protocol'
import type { CapabilityMcp } from '../../../shared/agent-capabilities'
import type { McpConfigurationPlan, McpConfigurationRecovery, McpConfigurationResult } from '../../../shared/mcp-configuration'
import { invalidateWorkspaceFiles, workspaceDirtyFiles } from '../file-drafts'
const props = defineProps<{ open: boolean; session: Session; sessions: WorkspaceContext[]; target: CapabilityMcp | null; revision: string }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; changed: [] }>()
const plan = ref<McpConfigurationPlan | null>(null), result = ref<McpConfigurationResult | null>(null), recoveries = ref<McpConfigurationRecovery[]>([])
const loading = ref(false), writing = ref(false), error = ref(''), request = ref('')
let generation = 0, owner = '', opener: HTMLElement | null = null
const unsaved = computed(() => workspaceDirtyFiles(plan.value?.cwd ?? props.session.cwd, props.sessions).length > 0)
const cannotApply = computed(() => !plan.value || loading.value || writing.value || unsaved.value || props.session.archived || ['starting', 'running', 'awaiting', 'stopping'].includes(props.session.state))
const state = (enabled: boolean | null) => enabled === null ? '未设置（原生默认）' : enabled ? '启用' : '停用'
const failure = (e: unknown) => e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '配置操作失败。'
async function discard() { const id = request.value, sessionId = owner; request.value = ''; plan.value = null; if (id && window.desktop) await window.desktop.discardMcpConfiguration(sessionId, id).catch(() => {}) }
async function list() { const seq = generation, id = props.session.id; try { const items = await window.desktop!.mcpConfigurationRecoveries(id); if (seq === generation) recoveries.value = items } catch (e) { if (seq === generation) error.value = failure(e) } }
async function prepare(recovery?: McpConfigurationRecovery) {
  if (!window.desktop || writing.value) return
  const seq = ++generation, id = props.session.id
  await discard(); if (seq !== generation || !props.open) return
  error.value = ''; result.value = null; loading.value = true; owner = id; request.value = crypto.randomUUID(); const requestId = request.value
  try {
    const value = recovery ? await window.desktop.prepareMcpRestore(id, requestId, recovery.id) : await window.desktop.prepareMcpToggle(id, requestId, props.revision, props.target!.id, props.target!.enabled === false)
    if (seq !== generation || !props.open) { await window.desktop.discardMcpConfiguration(id, requestId).catch(() => {}); return }
    plan.value = value
  } catch (e) { if (seq === generation) error.value = failure(e) }
  finally { if (seq === generation) loading.value = false }
}
async function apply() {
  if (!window.desktop || cannotApply.value || !plan.value) return
  const value = plan.value, seq = generation, id = props.session.id
  writing.value = true; plan.value = null; request.value = ''; error.value = ''
  try { const outcome = await window.desktop.applyMcpConfiguration(id, value.id); if (seq === generation) { result.value = outcome; invalidateWorkspaceFiles(value.cwd, props.sessions); await list(); emit('changed') } }
  catch (e) { if (seq === generation) error.value = failure(e) }
  finally { writing.value = false }
}
function close() { if (writing.value) return; generation++; loading.value = false; void discard(); emit('update:open', false) }
function focus(event: Event) { if (opener?.isConnected) { event.preventDefault(); opener.focus() } }
watch([() => props.open, () => props.session.id, () => props.target?.id], async () => {
  const seq = ++generation; await discard(); if (seq !== generation) return
  loading.value = false; error.value = ''; result.value = null; recoveries.value = []
  if (!props.open) return
  opener = document.activeElement as HTMLElement | null
  if (props.target) await prepare(); else await list()
}, { immediate: true })
onBeforeUnmount(() => { generation++; void discard() })
</script>
<template>
  <BSheet :open="open" :title="target ? '修改 MCP 配置' : 'MCP 恢复副本'" description="" side="right" class="mcp-configuration-panel" :close-on-outside="!writing" @update:open="!$event && close()" @close-auto-focus="focus">
    <div class="mcp-configuration-content">
      <BSpinner v-if="loading || writing" :label="writing ? '正在应用配置' : '正在检查配置'" />
      <p v-if="error" class="capability-error" role="alert">{{ error }}</p>
      <template v-if="plan">
        <strong>{{ plan.name }}</strong><code>{{ plan.path }}</code>
        <div class="mcp-configuration-change"><span>{{ state(plan.before) }}</span><span aria-hidden="true">→</span><strong>{{ state(plan.after) }}</strong></div>
        <p>{{ plan.action === 'restore' ? '恢复修改前的完整文件；当前文件变化时会拒绝覆盖。' : '只修改这个条目的启用状态。应用前保存完整恢复副本。' }}</p>
        <p>同一项目的原生 Codex 也会读取此文件。已有 Kona 进程将在下次发送时重启；信任、覆盖及实际加载仍需核验。</p>
        <p v-if="unsaved" role="alert" class="capability-error">此工作目录有未保存草稿，请先保存或放弃。</p>
        <p v-if="['starting', 'running', 'awaiting', 'stopping'].includes(session.state)" class="capability-error">请先结束当前任务再应用。</p>
      </template>
      <template v-if="result"><p role="status">{{ result.message }}</p><code>{{ result.path }}</code><p>恢复副本</p><code>{{ result.recoveryPath }}</code></template>
      <div v-if="!plan && !loading && !writing" class="mcp-recoveries">
        <p v-if="!target && !recoveries.length">此会话没有恢复副本。</p>
        <article v-for="item in recoveries" :key="item.id"><div class="capability-row"><strong>{{ item.name }}</strong><BButton v-if="item.status === 'applied' || item.status === 'prepared'" size="sm" @click="prepare(item)">检查恢复</BButton><span v-else>{{ item.status === 'restored' ? '已恢复' : '未应用' }}</span></div><code>{{ item.path }}</code><time>{{ new Date(item.createdAt).toLocaleString() }}</time></article>
      </div>
    </div>
    <template #footer><BButton v-if="plan" variant="primary" :disabled="cannotApply" @click="apply">{{ plan.action === 'restore' ? '恢复此配置' : '应用此修改' }}</BButton><BButton :disabled="writing" @click="close">{{ plan || loading ? '取消' : '关闭' }}</BButton></template>
  </BSheet>
</template>
<style>
.au-sheet.mcp-configuration-panel { --au-drawer-width: 540px; }
.mcp-configuration-content, .mcp-recoveries { display: grid; gap: 18px; font-size: 13px; line-height: 1.6; }
.mcp-configuration-content p { margin: 0; }
.mcp-configuration-content code { font: 12px/1.6 var(--au-font-mono); overflow-wrap: anywhere; color: var(--au-text-secondary); }
.mcp-configuration-change { display: flex; align-items: center; flex-wrap: wrap; gap: 18px; padding: 20px; border: 1px solid var(--au-line); border-radius: var(--au-radius-md); }
.mcp-recoveries article { display: grid; gap: 8px; border-top: 1px solid var(--au-line); padding-top: 14px; }
.mcp-recoveries time { color: var(--au-text-secondary); font-size: 12px; }
</style>
