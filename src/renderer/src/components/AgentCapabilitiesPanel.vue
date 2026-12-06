<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { BButton, BDisclosureGroup, BSearchField, BSheet, BSpinner, BTabView } from '@buddy-ui/vue'
import CapabilityManagerPanel from './CapabilityManagerPanel.vue'
import type { CapabilityRuntimeReport } from '../../../shared/capability-management'
import McpConfigurationPanel from './McpConfigurationPanel.vue'
import type { Session } from '../../../shared/protocol'
import type { CapabilityMcp, CapabilityPolicy, CapabilityReport, CapabilitySkill } from '../../../shared/agent-capabilities'
const props = defineProps<{ open: boolean; session: Session | null; sessions: Session[] }>()
const emit = defineEmits<{ 'update:open': [value: boolean] }>()
const report = ref<CapabilityReport | null>(null), busy = ref(false), error = ref(''), query = ref(''), tab = ref('skills'), details = ref(false)
const configurationOpen = ref(false), configurationTarget = ref<CapabilityMcp | null>(null)
function configure(item: CapabilityMcp | null) { configurationTarget.value = item; configurationOpen.value = true }
const managementOpen=ref(false),managementKind=ref<'skill'|'mcp'|'recovery'>('skill'),managementItem=ref<CapabilitySkill|CapabilityMcp|null>(null),managementReport=ref<CapabilityReport|null>(null),runtimeReport=ref<CapabilityRuntimeReport|null>(null),runtimeBusy=ref(false)
function manage(kind:'skill'|'mcp'|'recovery',item:CapabilitySkill|CapabilityMcp|null=null){managementKind.value=kind;managementItem.value=item;managementReport.value=report.value;managementOpen.value=true}
async function inspectRuntime(){if(!props.session||runtimeBusy.value)return;const id=props.session.id,seq=generation;runtimeBusy.value=true;error.value='';try{const value=await window.desktop!.inspectCapabilityRuntime(id);if(seq===generation&&props.open)runtimeReport.value=value}catch(e){if(seq===generation)error.value=e instanceof Error?e.message:'核验失败'}finally{runtimeBusy.value=false}}
const selected = ref(''), body = ref(''), bodyBusy = ref(false), bodyError = ref('')
let generation = 0, bodyGeneration = 0, viewGeneration = 0, scanning = '', returnTarget: HTMLElement | null = null
const policyLabel: Record<CapabilityPolicy, string> = { native: '原生配置候选', disabled: '本会话已禁用', isolated: '本会话使用隔离配置', unknown: '生效范围待核验' }
const originLabel: Record<string, string> = { user: '用户', project: '项目', plugin: '插件', system: '系统', shared: '共享', native: '原生', legacy: '兼容目录', admin: '管理员', local: '本地' }
const label = (value: string) => originLabel[value] ?? value
const matches = (values: string[]) => values.join('\n').toLowerCase().includes(query.value.trim().toLowerCase())
const skills = computed(() => report.value?.skills.filter(item => matches([item.name, item.description, item.path])) ?? [])
const servers = computed(() => report.value?.mcp.filter(item => matches([item.name, item.path, ...item.referenceNames])) ?? [])
const sources = computed(() => report.value?.sources.filter(item => matches([item.path, item.kind, item.origin])) ?? [])
const tabs = computed(() => [{ value: 'skills', label: `Skills ${report.value?.skills.length ?? ''}`.trim() }, { value: 'mcp', label: `MCP ${report.value?.mcp.length ?? ''}`.trim() }, { value: 'sources', label: '扫描来源' }, {value:'runtime',label:'运行时'}])
function resetBody() { bodyGeneration++; selected.value = ''; body.value = ''; bodyError.value = ''; bodyBusy.value = false }
async function cancel() {
  generation++; resetBody(); const id = scanning || report.value?.sessionId; scanning = ''; busy.value = false
  if (id) await window.desktop?.cancelCapabilityInspection(id).catch(() => {})
}
async function refresh() {
  const id = props.session?.id; if (!id || !window.desktop || busy.value || !props.open) return
  const current = ++generation; resetBody(); runtimeReport.value=null; report.value = null; error.value = ''; busy.value = true; scanning = id
  try { const result = await window.desktop.inspectAgentCapabilities(id); if (current === generation && props.open && props.session?.id === id) report.value = result }
  catch (e) { if (current === generation) error.value = e instanceof Error ? e.message : '扫描失败，请重试。' }
  finally { if (current === generation) { busy.value = false; scanning = '' } }
}
async function readSkill(skill: CapabilitySkill) {
  if (!report.value || !props.session || !window.desktop) return
  const current = ++bodyGeneration, id = props.session.id, revision = report.value.revision
  selected.value = skill.id; body.value = ''; bodyError.value = ''; bodyBusy.value = true
  try { const result = await window.desktop.readCapabilitySkill(id, revision, skill.id); if (current === bodyGeneration && props.open && props.session?.id === id && report.value?.revision === revision) body.value = result.text }
  catch (e) { if (current === bodyGeneration) bodyError.value = e instanceof Error ? e.message : '读取失败。' }
  finally { if (current === bodyGeneration) bodyBusy.value = false }
}
function focus(event: Event) { event.preventDefault(); (returnTarget?.isConnected ? returnTarget : document.querySelector<HTMLElement>('[aria-label="会话操作"]'))?.focus() }
watch([() => props.open, () => props.session?.id, () => props.session?.cwd], async () => {
  const view = ++viewGeneration; await cancel(); if (view !== viewGeneration) return
  configurationOpen.value = false; configurationTarget.value = null;managementOpen.value=false;runtimeReport.value=null
  report.value = null; error.value = ''; query.value = ''; tab.value = 'skills'; details.value = false
  if (props.open && props.session) { returnTarget = document.activeElement as HTMLElement | null; await refresh() }
}, { immediate: true })
onBeforeUnmount(() => { void cancel() })
</script>

<template>
  <BSheet :open="open" title="Skills 与 MCP" description="" side="right" class="capability-panel" @update:open="emit('update:open', $event)" @close-auto-focus="focus">
    <div class="capability-content">
      <div class="capability-toolbar"><p>本机配置 · 运行时未核验</p><BButton v-if="busy" size="sm" @click="cancel">取消扫描</BButton><BButton v-else size="sm" :disabled="!session" @click="refresh">刷新</BButton></div>
      <div v-if="busy" class="capability-empty" role="status"><BSpinner label="正在扫描本机配置" />正在扫描本机配置</div>
      <p v-if="error" role="alert" class="capability-error">{{ error }}</p>
      <template v-if="report">
        <div class="capability-policy"><span>Skills · {{ policyLabel[report.policy.skills] }}</span><span>MCP · {{ policyLabel[report.policy.mcp] }}</span></div>
        <BDisclosureGroup v-model:open="details" label="会话加载范围" variant="plain">
          <div class="capability-details"><p v-for="line in report.policy.details" :key="line">{{ line }}</p><p>{{ report.processNote }}</p><p v-for="line in report.warnings" :key="line">{{ line }}</p><p class="capability-path">{{ report.cwd }}</p><p>SkillBuddy {{ report.provider.branch }} · {{ report.provider.revision.slice(0, 12) }} · {{ new Date(report.scannedAt).toLocaleTimeString() }}</p></div>
        </BDisclosureGroup>
        <p v-if="report.truncated" role="alert" class="capability-error">扫描达到上限，清单不完整。</p>
        <BSearchField v-model="query" label="筛选配置" hidden-label placeholder="搜索名称或路径" />
        <BTabView v-model="tab" :tabs="tabs" label="能力清单" variant="plain">
          <template #default="{ value }">
            <div v-if="value === 'skills'" class="capability-list">
              <div class="capability-row"><BButton v-if="report.targets.some(t=>t.kind==='skill')" size="sm" @click="manage('skill')">新建／导入 Skill</BButton><BButton size="sm" variant="ghost" @click="manage('recovery')">恢复记录</BButton></div>
              <p v-if="!skills.length" class="capability-empty">{{ query ? '没有匹配的 Skill' : '扫描范围内没有发现 Skill' }}</p>
              <article v-for="skill in skills" :key="skill.id" class="capability-item">
                <div class="capability-row"><strong>{{ skill.name }}</strong><BButton size="sm" variant="ghost" :disabled="!!skill.problem || !skill.hash" @click="selected === skill.id ? resetBody() : readSkill(skill)">{{ selected === skill.id ? '收起正文' : '查看正文' }}</BButton></div>
                <BButton v-if="skill.targetId" size="sm" variant="ghost" @click="manage('skill',skill)">管理 Skill…</BButton>
                <p v-if="skill.description">{{ skill.description }}</p>
                <p class="capability-meta">{{ label(skill.scope) }}{{ skill.origin !== skill.scope ? ` · ${label(skill.origin)}` : '' }}{{ skill.ownershipReadOnly ? '来源维护' : '' }}{{ !skill.enabled ? ' · 已停用' : '' }}{{ skill.drift ? ' · 同名内容不同' : '' }}</p>
                <p class="capability-path">{{ skill.path }}</p>
                <p v-if="skill.problem" class="capability-error">{{ skill.problem }}</p>
                <template v-if="selected === skill.id"><BSpinner v-if="bodyBusy" label="读取 Skill 正文" /><p v-if="bodyError" role="alert" class="capability-error">{{ bodyError }}</p><pre v-if="body" class="capability-body">{{ body }}</pre></template>
              </article>
            </div>
            <div v-else-if="value === 'mcp'" class="capability-list">
              <div class="capability-row"><p class="capability-hint">配置引用检查不代表认证成功或服务已连接。</p><BButton v-if="session?.agentId === 'codex'" size="sm" variant="ghost" @click="configure(null)">恢复副本</BButton></div>
              <div class="capability-row"><BButton v-if="report.targets.some(t=>t.kind==='mcp')" size="sm" @click="manage('mcp')">新增 MCP</BButton><BButton size="sm" variant="ghost" @click="manage('recovery')">恢复记录</BButton></div>
              <p v-if="!servers.length" class="capability-empty">{{ query ? '没有匹配的 MCP' : '扫描范围内没有发现 MCP 配置' }}</p>
              <article v-for="server in servers" :key="server.id" class="capability-item">
                <div class="capability-row"><strong>{{ server.name }}</strong><BButton v-if="server.toggleSupported" size="sm" variant="ghost" :disabled="!!session?.archived" @click="configure(server)">{{ server.enabled === false ? '启用配置…' : '停用配置…' }}</BButton><span v-else class="capability-meta">{{ server.transport }}</span></div>
                <BButton v-if="server.targetId" size="sm" variant="ghost" @click="manage('mcp',server)">编辑／移除…</BButton>
                <p class="capability-meta">{{ label(server.scope) }} · {{ server.surface }}{{ server.enabled === false ? ' · 配置已停用' : '' }}{{ server.drift ? ' · 同名定义不同' : '' }}{{ server.ownershipReadOnly ? ' · 来源维护' : '' }}</p>
                <p>{{ server.prerequisites === 'missing' ? `缺少引用：${server.missing.join('、')}` : server.prerequisites === 'oauth' ? '需要 OAuth，尚未核验' : server.prerequisites === 'present' ? '未发现缺失引用' : '引用状态未知' }}</p>
                <p v-if="server.referenceNames.length" class="capability-meta">引用：{{ server.referenceNames.join('、') }}</p><p class="capability-path">{{ server.path }}</p>
              </article>
            </div>
            <div v-else-if="value==='runtime'" class="capability-list"><p class="capability-hint">核验读取已有 Codex 会话的原生清单，MCP 发现可能建立连接；不会调用工具或发送模型消息。</p><BButton :disabled="session?.agentId!=='codex'||runtimeBusy" @click="inspectRuntime">{{runtimeBusy?'正在核验…':'核验当前进程'}}</BButton><p v-if="session?.agentId!=='codex'" class="capability-hint">此 Agent 尚未提供可核验的会话清单接口。</p><template v-if="runtimeReport"><p>{{runtimeReport.detail}}</p><time class="capability-meta">{{new Date(runtimeReport.checkedAt).toLocaleString()}}</time><article v-for="item in runtimeReport.servers" :key="item.name" class="capability-item"><strong>{{item.name}} · {{item.status}}</strong><p>认证：{{item.auth}}</p><p>工具：{{item.tools.join('、')||'无'}}</p></article><article v-for="item in runtimeReport.skills" :key="item.path" class="capability-item"><strong>{{item.name}} · {{item.enabled?'启用':'停用'}}</strong><code class="capability-path">{{item.path}}</code></article></template></div>
            <div v-else class="capability-list"><p v-if="!sources.length" class="capability-empty">没有匹配的来源</p><article v-for="(source, index) in sources" :key="`${source.path}-${index}`" class="capability-item"><div class="capability-row"><strong>{{ source.kind === 'skill' ? 'Skills' : 'MCP' }} · {{ label(source.scope) }}</strong><span class="capability-meta">{{ source.status === 'missing' ? '未找到' : source.status === 'error' ? '读取失败' : '已扫描' }}</span></div><p class="capability-path">{{ source.path }}</p><p v-if="source.problem" class="capability-error">{{ source.problem }}</p></article></div>
          </template>
        </BTabView>
      </template>
      <p v-else-if="!busy && !error" class="capability-empty">点击刷新读取本会话的配置来源。</p>
    </div>
  </BSheet>
  <CapabilityManagerPanel v-if="session&&managementReport" v-model:open="managementOpen" :session="session" :sessions="sessions" :report="managementReport" :kind="managementKind" :item="managementItem" @changed="refresh" />
  <McpConfigurationPanel v-if="session" v-model:open="configurationOpen" :session="session" :sessions="sessions" :target="configurationTarget" :revision="report?.revision ?? ''" @changed="refresh" />
</template>
<style>
.au-sheet.capability-panel { --au-drawer-width: 620px; width: min(620px, 100vw); max-width: 100vw; }
.capability-content { display: grid; gap: 14px; min-width: 0; }
.capability-content p { margin: 0; overflow-wrap: anywhere; }
.capability-toolbar, .capability-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.capability-toolbar p, .capability-meta, .capability-path, .capability-hint { color: var(--au-text-secondary); font-size: 12px; }
.capability-policy { display: flex; flex-wrap: wrap; gap: 6px 20px; font-size: 13px; }
.capability-details { display: grid; gap: 10px; font-size: 13px; line-height: 1.6; color: var(--au-text-secondary); }
.capability-list { min-width: 0; }
.capability-item { display: grid; gap: 8px; padding: 16px 0; border-bottom: 1px solid var(--au-line); font-size: 13px; line-height: 1.5; }
.capability-row strong { overflow-wrap: anywhere; min-width: 0; font-size: 14px; }
.capability-row button { flex-shrink: 0; }
.capability-path { font-family: var(--au-font-mono); word-break: break-all; }
.capability-error { color: var(--au-danger); font-size: 13px; }
.capability-empty { display: flex; justify-content: center; align-items: center; gap: 8px; padding: 30px 8px; color: var(--au-text-secondary); font-size: 13px; }
.capability-body { margin: 0; padding: 12px; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 440px; overflow: auto; background: var(--au-surface-muted); border-radius: var(--au-radius-md); font-size: 12px; user-select: text; }
@media (max-width: 600px) { .capability-toolbar { align-items: flex-start; } .capability-policy { display: grid; } }
</style>
