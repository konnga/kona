<script setup lang="ts">
import { t, intlLocale } from '../i18n'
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
const state = (enabled: boolean | null) => enabled === null ? t('未设置（原生默认）') : enabled ? t('启用') : t('停用')
const failure = (e: unknown) => e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('配置操作失败。')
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
  <BSheet :open="open" :title="target ? t('修改 MCP 配置') : t('MCP 恢复副本')" description="" side="right" class="mcp-configuration-panel" :close-on-outside="!writing" @update:open="!$event && close()" @close-auto-focus="focus">
    <div class="mcp-configuration-content">
      <div v-if="loading || writing" class="git-remote-loading"><BSpinner :label="writing ? t('正在应用配置') : t('正在检查配置')" size="sm" /></div>
      <p v-if="error" class="capability-error" role="alert">{{ error }}</p>
      <section v-if="plan" class="sheet-card">
        <div class="sheet-card-head">
          <strong>{{ plan.name }}</strong>
          <span class="sheet-pill">{{ plan.action === 'restore' ? t('恢复副本') : t('启停配置') }}</span>
        </div>
        <code class="mcp-config-path">{{ plan.path }}</code>
        <div class="mcp-configuration-change">
          <span class="sheet-pill">{{ state(plan.before) }}</span>
          <span class="muted" aria-hidden="true">→</span>
          <span class="sheet-pill" :data-tone="plan.after ? 'success' : 'warning'">{{ state(plan.after) }}</span>
        </div>
        <p class="muted">{{ plan.action === 'restore' ? t('恢复修改前的完整文件；当前文件变化时会拒绝覆盖。') : t('只修改这个条目的启用状态，应用前保存完整恢复副本。') }}</p>
        <p class="muted">{{ t('同一项目的原生 Codex 也会读取此文件；已有 Kona 进程将在下次发送时重启。') }}</p>
        <p v-if="unsaved" role="alert" class="capability-error">{{ t('此工作目录有未保存草稿，请先保存或放弃。') }}</p>
        <p v-if="['starting', 'running', 'awaiting', 'stopping'].includes(session.state)" class="capability-error">{{ t('请先结束当前任务再应用。') }}</p>
      </section>
      <section v-if="result" class="sheet-card">
        <p role="status" class="git-push-result-msg" data-status="pushed">{{ result.message }}</p>
        <dl class="sheet-kv-grid">
          <div class="sheet-kv-wide"><dt>{{ t('配置文件') }}</dt><dd><code>{{ result.path }}</code></dd></div>
          <div class="sheet-kv-wide"><dt>{{ t('恢复副本') }}</dt><dd><code>{{ result.recoveryPath }}</code></dd></div>
        </dl>
      </section>
      <div v-if="!plan && !loading && !writing" class="mcp-recoveries">
        <p v-if="!target && !recoveries.length" class="git-remote-empty-card">{{ t('此会话没有恢复副本。') }}</p>
        <div v-else-if="recoveries.length" class="mcp-recovery-cards">
          <article v-for="item in recoveries" :key="item.id" class="mcp-recovery-row">
            <div class="capability-row">
              <strong>{{ item.name }}</strong>
              <BButton v-if="item.status === 'applied' || item.status === 'prepared'" variant="secondary" size="sm" @click="prepare(item)">{{ t('检查恢复') }}</BButton>
              <span v-else class="sheet-pill">{{ item.status === 'restored' ? t('已恢复') : t('未应用') }}</span>
            </div>
            <code>{{ item.path }}</code>
            <time>{{ new Date(item.createdAt).toLocaleString(intlLocale()) }}</time>
          </article>
        </div>
      </div>
    </div>
    <template #footer>
      <BButton :disabled="writing" @click="close">{{ plan || loading ? t('取消') : t('关闭') }}</BButton>
      <BButton v-if="plan" variant="primary" :disabled="cannotApply" @click="apply">{{ plan.action === 'restore' ? t('恢复此配置') : t('应用此修改') }}</BButton>
    </template>
  </BSheet>
</template>
<style>
.au-sheet.mcp-configuration-panel { --au-drawer-width: 540px; }
.mcp-configuration-panel .au-sheet-footer { display: flex; justify-content: flex-end; gap: 8px; }
.mcp-configuration-content, .mcp-recoveries { display: flex; flex-direction: column; gap: 14px; font-size: 13px; line-height: 1.6; min-width: 0; }
.mcp-configuration-content p { margin: 0; font-size: 12.5px; }
.mcp-configuration-content code { font: 12px/1.6 var(--au-font-mono); overflow-wrap: anywhere; color: var(--au-text-secondary); }
.mcp-configuration-change { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; padding: 12px 14px; border: 1px solid var(--au-line); border-radius: var(--au-radius-control, 8px); background: color-mix(in srgb, var(--au-surface-muted) 50%, var(--au-surface)); }
.mcp-recovery-cards { border: 1px solid var(--au-line); border-radius: var(--au-radius-control, 8px); overflow: hidden; background: var(--au-surface); }
.mcp-recovery-row { display: grid; gap: 5px; padding: 12px 14px; border-bottom: 1px solid var(--au-line); }
.mcp-recovery-row:last-child { border-bottom: 0; }
.mcp-recovery-row time { color: var(--au-text-secondary); font-size: 12px; font-variant-numeric: tabular-nums; }
</style>
