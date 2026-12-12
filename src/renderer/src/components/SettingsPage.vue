<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, ref } from 'vue'
import { ArrowLeft, Bot, ChartColumn, FolderOpen, Info, Keyboard, Palette, PanelLeft, Plus, RefreshCw, RotateCcw, Settings } from '@lucide/vue'
import { BButton, BScrollArea, BSearchField, BSegmentedControl, BSelectButton, BSlider, BSwitch } from '@buddy-ui/vue'
import type { AgentId, AgentInfo, HistoryMode, Project } from '../../../shared/protocol'
import type { RuntimeStatus } from '../../../shared/runtime'
import AgentSettings from './AgentSettings.vue'
import AppearanceSettings from './AppearanceSettings.vue'
import KeyboardShortcuts from './KeyboardShortcuts.vue'
import PlatformGovernanceSettings from './PlatformGovernanceSettings.vue'
import type { AppearanceMode, AppearancePreferences } from '../appearance'
import { useCurrency } from '../currency'
import { useAppToast } from '../toast'
import { workbenchPreferences, type DefaultWorkspaceView, type DiffViewMode, type SendShortcutMode } from '../workbench-preferences'

const UsagePricingSettings = defineAsyncComponent(() => import('./UsagePricingSettings.vue'))

declare const __KONA_APP_VERSION__: string
const version = __KONA_APP_VERSION__
const currency = useCurrency()
const toast = useAppToast()
const isMac = window.desktop?.isMac ?? navigator.platform.startsWith('Mac')

const props = defineProps<{
  effectiveTheme: AppearanceMode
  agents: AgentInfo[]
  detectingAgents: boolean
  detectedAgentCount: number | null
  projects: Project[]
  runtime: RuntimeStatus
  available: boolean
  error: string
}>()
const theme = defineModel<'system' | 'light' | 'dark'>('theme', { required: true })
const appearance = defineModel<AppearancePreferences>('appearance', { required: true })
const workspaceOpen = defineModel<boolean>('workspaceOpen', { required: true })
const navigationCollapsed = defineModel<boolean>('navigationCollapsed', { required: true })
const navigationWidth = defineModel<number>('navigationWidth', { required: true })
const split = defineModel<number>('split', { required: true })
const historyMode = defineModel<HistoryMode>('historyMode', { required: true })
const isolated = defineModel<boolean>('isolated', { required: true })
const section = defineModel<string>('section', { required: true })

const search = ref('')
const searchField = ref<HTMLElement>()
const detailRoot = ref<HTMLElement>()
const emit = defineEmits<{
  close: []
  detect: []
  agentChanged: []
  workbuddy: []
  doubao: []
  addProject: []
  native: [projectId: string]
  reconnect: []
  reorderAgents: [ids: readonly AgentId[]]
}>()

const sections = [
  { id: 'general', label: '通用', icon: Settings, terms: ['货币', '费用', '历史保存', '工作副本', 'currency', '发送', '回车', '快捷键', '思考', '工具过程', '通知', '提醒', 'worktree', '审批', '策略', 'webhook', '飞书', 'slack', '提示词', '片段'] },
  { id: 'appearance', label: '外观', icon: Palette, terms: ['主题', '浅色', '深色', '跟随系统', '强调色', '背景', '前景', '界面字体', '代码字体', '字号', '光标', '预设', '密度', '连字', '对比度', '半透明', '侧边栏', '导入', '导出', 'theme', 'light', 'dark', 'font', 'accent', 'preset', 'density', 'ligature'] },
  { id: 'workspace', label: '工作区', icon: PanelLeft, terms: ['导航', '布局', '宽度', '对话栏', '自动换行', '行号', '差异', 'diff', '分栏', '统一', '终端', '文件', '默认视图'] },
  { id: 'shortcuts', label: '键盘快捷键', icon: Keyboard, terms: ['按键', '组合键', '热键', '命令面板', 'keyboard', 'shortcuts'] },
  { id: 'agents', label: 'Agent', icon: Bot, terms: ['代理', '安装', '账号', '模型', '程序', '连接', 'codex', 'claude'] },
  { id: 'projects', label: '项目', icon: FolderOpen, terms: ['路径', '原生会话', '添加项目', '门禁', '验证', '规则', '同步', 'agents.md', 'claude.md', '定时', '巡检'] },
  { id: 'usage', label: '用量与价格', icon: ChartColumn, terms: ['额度', '汇率', '价格', '费用', 'token', '预算', '上限', '预警'] },
  { id: 'about', label: '关于', icon: Info, terms: ['版本', '后台', '重新连接'] },
]

interface SettingEntry {
  id: string
  section: string
  sectionLabel: string
  label: string
  terms: string[]
}

const settingEntries: SettingEntry[] = [
  { id: 'general-send-shortcut', section: 'general', sectionLabel: '通用', label: '发送消息快捷键', terms: ['enter', 'command', 'ctrl', '发送', '换行', '回车'] },
  { id: 'general-expand-process', section: 'general', sectionLabel: '通用', label: '默认展开思考与工具过程', terms: ['思考', '推理', '工具调用', '展开', '折叠'] },
  { id: 'general-notifications', section: 'general', sectionLabel: '通用', label: '后台会话完成与确认提醒', terms: ['通知', '提醒', '桌面通知', '权限', '后台'] },
  { id: 'general-currency', section: 'general', sectionLabel: '通用', label: '费用换算货币', terms: ['currency', '货币', '汇率', '人民币', '美元'] },
  { id: 'general-history-mode', section: 'general', sectionLabel: '通用', label: '新会话历史保存', terms: ['历史', '保存', 'native', 'local'] },
  { id: 'general-isolated', section: 'general', sectionLabel: '通用', label: '新会话使用独立工作副本', terms: ['worktree', '独立工作副本', '隔离', 'git'] },
  { id: 'general-approval-policy', section: 'general', sectionLabel: '通用', label: '统一审批策略与信任命令规则', terms: ['审批', '策略', '只读', '自动放行', '信任命令', '高危'] },
  { id: 'general-webhook', section: 'general', sectionLabel: '通用', label: '外部通知 Webhook（飞书 / Slack）', terms: ['webhook', '通知', '飞书', 'slack', '推送'] },
  { id: 'general-snippets', section: 'general', sectionLabel: '通用', label: '常用提示词片段', terms: ['提示词', '片段', 'snippet', '模板'] },
  { id: 'projects-gates', section: 'projects', sectionLabel: '项目', label: '项目质量门禁（Verification Gates）', terms: ['门禁', '验证', 'typecheck', 'test', '自动修复'] },
  { id: 'projects-rules', section: 'projects', sectionLabel: '项目', label: '跨 Agent 项目规则同步', terms: ['agents.md', 'claude.md', 'cursorrules', '规则同步'] },
  { id: 'projects-schedules', section: 'projects', sectionLabel: '项目', label: '定时巡检任务', terms: ['定时', '巡检', 'schedule', 'cron'] },
  { id: 'usage-budget', section: 'usage', sectionLabel: '用量与价格', label: '费用预算护栏与超限预警', terms: ['预算', '上限', '预警', 'budget'] },
  { id: 'appearance-mode', section: 'appearance', sectionLabel: '外观', label: '主题模式（跟随系统 / 浅色 / 深色）', terms: ['浅色', '深色', '跟随系统', 'theme', 'light', 'dark'] },
  { id: 'appearance-presets', section: 'appearance', sectionLabel: '外观', label: '主题预设与自定义方案', terms: ['预设', '暖纸', '暗夜蓝', 'oled', '高对比', '自定义主题'] },
  { id: 'appearance-accent', section: 'appearance', sectionLabel: '外观', label: '强调色', terms: ['accent', '主色', '颜色', 'hex'] },
  { id: 'appearance-background', section: 'appearance', sectionLabel: '外观', label: '背景色', terms: ['background', '背景', '颜色'] },
  { id: 'appearance-foreground', section: 'appearance', sectionLabel: '外观', label: '前景色', terms: ['foreground', '前景', '文字颜色'] },
  { id: 'appearance-ui-font', section: 'appearance', sectionLabel: '外观', label: '界面字体', terms: ['ui font', '字体', '自定义字体'] },
  { id: 'appearance-code-font', section: 'appearance', sectionLabel: '外观', label: '代码字体', terms: ['code font', '等宽字体', 'monospace'] },
  { id: 'appearance-code-ligatures', section: 'appearance', sectionLabel: '外观', label: '代码连字', terms: ['ligatures', '连字', '字体'] },
  { id: 'appearance-contrast', section: 'appearance', sectionLabel: '外观', label: '对比度', terms: ['contrast', '层次', '可读性'] },
  { id: 'appearance-translucent-sidebar', section: 'appearance', sectionLabel: '外观', label: '半透明侧边栏', terms: ['vibrancy', '毛玻璃', '半透明', '侧边栏'] },
  { id: 'appearance-density', section: 'appearance', sectionLabel: '外观', label: '界面密度', terms: ['紧凑', '舒适', '宽松', 'density', '间距'] },
  { id: 'appearance-ui-font-size', section: 'appearance', sectionLabel: '外观', label: '界面字号', terms: ['字号', '字体大小'] },
  { id: 'appearance-code-font-size', section: 'appearance', sectionLabel: '外观', label: '代码字号', terms: ['代码字号', '字体大小'] },
  { id: 'appearance-pointer-cursors', section: 'appearance', sectionLabel: '外观', label: '交互控件使用指针光标', terms: ['光标', 'cursor', '指针'] },
  { id: 'workspace-nav', section: 'workspace', sectionLabel: '工作区', label: '展开会话导航', terms: ['导航', '侧边栏', '布局'] },
  { id: 'workspace-open', section: 'workspace', sectionLabel: '工作区', label: '展开桌面工作区', terms: ['工作区', '右栏', '布局'] },
  { id: 'workspace-default-view', section: 'workspace', sectionLabel: '工作区', label: '新会话默认工作区视图', terms: ['默认视图', '文件', '变更', '终端', '收起'] },
  { id: 'workspace-split', section: 'workspace', sectionLabel: '工作区', label: '对话栏宽度', terms: ['宽度', '分栏', '比例'] },
  { id: 'workspace-code-wrap', section: 'workspace', sectionLabel: '工作区', label: '代码默认自动换行', terms: ['自动换行', 'wrap', '代码'] },
  { id: 'workspace-code-line-numbers', section: 'workspace', sectionLabel: '工作区', label: '代码编辑器显示行号', terms: ['行号', 'line numbers', '编辑器'] },
  { id: 'workspace-diff-mode', section: 'workspace', sectionLabel: '工作区', label: '默认差异视图', terms: ['diff', '差异', '分栏', '统一'] },
]

const visibleSections = computed(() => {
  const query = search.value.trim().toLocaleLowerCase()
  if (!query) return sections
  return sections.filter(item => [item.label, ...item.terms].some(term => term.toLocaleLowerCase().includes(query)))
})

const matchedSettings = computed(() => {
  const query = search.value.trim().toLocaleLowerCase()
  if (!query) return []
  return settingEntries.filter(entry =>
    [entry.label, entry.sectionLabel, ...entry.terms].some(term => term.toLocaleLowerCase().includes(query)),
  ).slice(0, 8)
})

const isSearching = computed(() => !!search.value.trim())
const heading = ref<HTMLElement>(), scroll = ref<InstanceType<typeof BScrollArea>>()
const title = computed(() => sections.find(item => item.id === section.value)?.label ?? '通用')

const sendShortcutOptions: { value: SendShortcutMode; label: string }[] = [
  { value: 'enter', label: 'Enter' },
  { value: 'mod-enter', label: isMac ? '⌘Enter' : 'Ctrl+Enter' },
]

const diffViewOptions: { value: DiffViewMode; label: string }[] = [
  { value: 'unified', label: '统一视图' },
  { value: 'split', label: '分栏对比' },
]

const defaultWorkspaceOptions: { value: DefaultWorkspaceView; label: string }[] = [
  { value: 'closed', label: '收起' },
  { value: 'files', label: '文件' },
  { value: 'commit', label: '变更' },
  { value: 'terminal', label: '终端' },
]

const layoutAtDefault = computed(() =>
  workspaceOpen.value === true
  && navigationCollapsed.value === false
  && navigationWidth.value === 232
  && Math.round(split.value) === 58
  && workbenchPreferences.defaultWorkspaceView === 'closed',
)

let highlightTimer: ReturnType<typeof setTimeout> | undefined
let highlightedNode: HTMLElement | null = null

async function select(id: string) {
  section.value = id
  search.value = ''
  await nextTick()
  scroll.value?.scrollTo({ top: 0 })
  heading.value?.focus()
}

async function jumpToSetting(entry: SettingEntry) {
  section.value = entry.section
  search.value = ''
  await nextTick()
  await nextTick()
  const target = detailRoot.value?.querySelector<HTMLElement>(`[data-setting-id="${entry.id}"]`)
  if (!target) {
    scroll.value?.scrollTo({ top: 0 })
    heading.value?.focus()
    return
  }
  target.scrollIntoView({ behavior: 'smooth', block: 'center' })
  highlightedNode?.classList.remove('is-setting-highlighted')
  clearTimeout(highlightTimer)
  target.classList.add('is-setting-highlighted')
  highlightedNode = target
  highlightTimer = setTimeout(() => {
    target.classList.remove('is-setting-highlighted')
    if (highlightedNode === target) highlightedNode = null
  }, 1600)
}

function resetLayout() {
  const prev = {
    workspaceOpen: workspaceOpen.value,
    navigationCollapsed: navigationCollapsed.value,
    navigationWidth: navigationWidth.value,
    split: split.value,
    defaultWorkspaceView: workbenchPreferences.defaultWorkspaceView,
  }
  workspaceOpen.value = true
  navigationCollapsed.value = false
  navigationWidth.value = 232
  split.value = 58
  workbenchPreferences.defaultWorkspaceView = 'closed'
  toast.notify({
    title: '工作区布局已恢复默认',
    duration: 5000,
    action: { label: '撤销', altText: '撤销恢复默认布局' },
    onAction: () => {
      workspaceOpen.value = prev.workspaceOpen
      navigationCollapsed.value = prev.navigationCollapsed
      navigationWidth.value = prev.navigationWidth
      split.value = prev.split
      workbenchPreferences.defaultWorkspaceView = prev.defaultWorkspaceView
    },
  })
}

function resetSplit() {
  const prev = split.value
  if (Math.round(prev) === 58) return
  split.value = 58
  toast.notify({
    title: '对话栏宽度已重置为 58%',
    duration: 4000,
    action: { label: '撤销', altText: '撤销重置对话栏宽度' },
    onAction: () => { split.value = prev },
  })
}

function handleEscape(event: KeyboardEvent) {
  if (event.defaultPrevented) return
  if (search.value.trim()) {
    event.preventDefault()
    search.value = ''
    return
  }
  emit('close')
}

function handlePageKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
  const target = event.target instanceof HTMLElement ? event.target : null
  const editable = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable))
  if (event.key === '/' && !editable) {
    event.preventDefault()
    searchField.value?.querySelector<HTMLInputElement>('input')?.focus()
  }
}

function handleNavKeydown(event: KeyboardEvent) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  const list = visibleSections.value
  if (!list.length) return
  event.preventDefault()
  const currentIndex = list.findIndex(item => item.id === section.value)
  const delta = event.key === 'ArrowDown' ? 1 : -1
  const nextIndex = currentIndex < 0 ? 0 : (currentIndex + delta + list.length) % list.length
  const next = list[nextIndex]
  if (!next) return
  section.value = next.id
  void nextTick(() => {
    const navButtons = (event.currentTarget as HTMLElement | null)?.querySelectorAll<HTMLButtonElement>('button')
    navButtons?.[nextIndex]?.focus()
  })
}

const runtimeLabel = computed(() => ({
  connected: '已连接',
  disconnected: '未连接',
  'update-pending': '等待更新',
  updating: '正在更新',
  legacy: '需要更新',
})[props.runtime.state])

onMounted(() => { heading.value?.focus() })
defineExpose({ select })
</script>

<template>
  <section class="settings-page" aria-label="设置" @keydown.esc="handleEscape" @keydown="handlePageKeydown">
    <aside class="settings-page-sidebar">
      <div class="settings-sidebar-top">
        <BButton variant="ghost" @click="emit('close')"><ArrowLeft aria-hidden="true" />返回应用</BButton>
      </div>
      <div ref="searchField" class="settings-sidebar-search">
        <BSearchField v-model="search" label="搜索设置" placeholder="搜索设置（/）" hidden-label />
      </div>
      <BScrollArea label="设置分类" orientation="both" class="settings-nav-scroll" :viewport-attrs="{ role: 'navigation', tabindex: -1 }">
        <div class="settings-page-navigation" @keydown="handleNavKeydown">
          <BButton v-for="item in visibleSections" :key="item.id" variant="ghost" :aria-current="section === item.id ? 'page' : undefined" @click="select(item.id)">
            <component :is="item.icon" aria-hidden="true" />{{ item.label }}
          </BButton>
          <p v-if="isSearching && !visibleSections.length" class="settings-search-empty muted">没有匹配的设置</p>
        </div>
      </BScrollArea>
    </aside>
    <BScrollArea ref="scroll" label="设置内容" class="settings-page-scroll">
      <div ref="detailRoot" class="settings-page-detail">
        <section v-if="isSearching && matchedSettings.length" class="settings-search-results" aria-label="匹配的设置项">
          <h2 class="settings-group-title">直达设置项</h2>
          <div class="settings-card">
            <button
              v-for="entry in matchedSettings"
              :key="entry.id"
              type="button"
              class="settings-search-hit"
              @click="jumpToSetting(entry)"
            >
              <span>{{ entry.label }}</span>
              <span class="settings-search-hit-section">{{ entry.sectionLabel }}</span>
            </button>
          </div>
        </section>

        <div class="settings-detail-heading">
          <h1 ref="heading" tabindex="-1">{{ title }}</h1>
          <BButton v-if="section === 'agents'" size="sm" :disabled="!available || detectingAgents" :aria-busy="detectingAgents" @click="emit('detect')">
            <RefreshCw aria-hidden="true" />{{ detectingAgents ? '检测中…' : '检测本机 Agent' }}
          </BButton>
          <BButton v-else-if="section === 'projects'" size="sm" :disabled="!available" @click="emit('addProject')">
            <Plus aria-hidden="true" />添加项目
          </BButton>
        </div>
        <p v-if="error" class="inspection-error" role="alert">{{ error }}</p>

        <template v-if="section === 'general'">
          <section class="settings-group">
            <h2 class="settings-group-title">对话与习惯</h2>
            <div class="settings-card">
              <div class="settings-row" data-setting-id="general-send-shortcut">
                <div class="settings-row-copy">
                  <span>发送消息快捷键</span>
                  <p class="muted">{{ workbenchPreferences.sendShortcut === 'enter' ? 'Enter 发送，Shift+Enter 换行' : `${isMac ? '⌘Enter' : 'Ctrl+Enter'} 发送，Enter 换行` }}</p>
                </div>
                <BSegmentedControl v-model="workbenchPreferences.sendShortcut" label="发送消息快捷键" :options="sendShortcutOptions" />
              </div>
              <div class="settings-row" data-setting-id="general-expand-process">
                <span>默认展开思考与工具过程</span>
                <BSwitch v-model="workbenchPreferences.expandProcessByDefault" label="默认展开思考与工具过程" />
              </div>
              <div class="settings-row" data-setting-id="general-notifications">
                <div class="settings-row-copy">
                  <span>后台会话完成与确认提醒</span>
                  <p class="muted">非当前会话完成或等待权限时显示提醒</p>
                </div>
                <BSwitch v-model="workbenchPreferences.desktopNotifications" label="后台会话完成与确认提醒" />
              </div>
            </div>
          </section>

          <section class="settings-group">
            <h2 class="settings-group-title">新会话与费用</h2>
            <div class="settings-card">
              <div class="settings-row" data-setting-id="general-currency">
                <span>费用换算货币</span>
                <BSelectButton v-model="currency.preference.value" label="费用换算货币" :options="currency.options.value" :disabled="currency.saving.value" />
              </div>
              <div class="settings-row" data-setting-id="general-history-mode">
                <span>新会话历史保存</span>
                <BSelectButton v-model="historyMode" label="新会话历史保存" :options="[{ value: 'native', label: '由 Agent 保存' }, { value: 'local', label: '同时保留 Kona 运行记录' }]" />
              </div>
              <div class="settings-row" data-setting-id="general-isolated">
                <div class="settings-row-copy">
                  <span>新会话使用独立工作副本</span>
                  <p class="muted">在独立 Git worktree 中运行，不直接改动主工作区</p>
                </div>
                <BSwitch v-model="isolated" label="新会话使用独立工作副本" />
              </div>
            </div>
          </section>
          <p v-if="currency.error.value" role="alert" class="inspection-error">{{ currency.error.value }}</p>
          <PlatformGovernanceSettings mode="general" :available="available" />
        </template>

        <AppearanceSettings v-else-if="section === 'appearance'" v-model:theme="theme" v-model:preferences="appearance" :effective-theme="effectiveTheme" />
        <KeyboardShortcuts v-else-if="section === 'shortcuts'" />

        <template v-else-if="section === 'workspace'">
          <section class="settings-group">
            <header class="settings-group-heading">
              <h2 class="settings-group-title">布局</h2>
              <BButton size="sm" variant="ghost" :disabled="layoutAtDefault" @click="resetLayout">
                <RotateCcw aria-hidden="true" />恢复默认布局
              </BButton>
            </header>
            <div class="settings-card">
              <div class="settings-row" data-setting-id="workspace-nav">
                <span>展开会话导航</span>
                <BSwitch :model-value="!navigationCollapsed" label="展开会话导航" @update:model-value="navigationCollapsed = !$event" />
              </div>
              <div class="settings-row" data-setting-id="workspace-open">
                <span>展开桌面工作区</span>
                <BSwitch v-model="workspaceOpen" label="展开桌面工作区" />
              </div>
              <div class="settings-row" data-setting-id="workspace-default-view">
                <span>新会话默认工作区视图</span>
                <BSelectButton v-model="workbenchPreferences.defaultWorkspaceView" label="新会话默认工作区视图" :options="defaultWorkspaceOptions" />
              </div>
              <div class="settings-row settings-row-slider" data-setting-id="workspace-split" title="双击滑块恢复默认宽度" @dblclick="resetSplit">
                <BSlider v-model="split" label="对话栏宽度" :min="30" :max="75" :step="1" :value-text="`${Math.round(split)}%`" />
              </div>
            </div>
          </section>

          <section class="settings-group">
            <h2 class="settings-group-title">代码与差异</h2>
            <div class="settings-card">
              <div class="settings-row" data-setting-id="workspace-code-wrap">
                <span>代码默认自动换行</span>
                <BSwitch v-model="workbenchPreferences.codeWrap" label="代码默认自动换行" />
              </div>
              <div class="settings-row" data-setting-id="workspace-code-line-numbers">
                <span>代码编辑器显示行号</span>
                <BSwitch v-model="workbenchPreferences.codeLineNumbers" label="代码编辑器显示行号" />
              </div>
              <div class="settings-row" data-setting-id="workspace-diff-mode">
                <span>默认差异视图</span>
                <BSegmentedControl v-model="workbenchPreferences.diffViewMode" label="默认差异视图" :options="diffViewOptions" />
              </div>
            </div>
          </section>
        </template>

        <AgentSettings v-else-if="section === 'agents'" :agents="agents" :available="available" :detected-count="detectedAgentCount" @changed="emit('agentChanged')" @workbuddy="emit('workbuddy')" @doubao="emit('doubao')" @reorder-agents="emit('reorderAgents', $event)" />

        <template v-else-if="section === 'projects'">
          <div v-if="projects.length" class="settings-card">
            <div v-for="project in projects" :key="project.id" class="settings-row settings-project">
              <div><strong>{{ project.name }}</strong><span>{{ project.path }}</span></div>
              <BButton variant="ghost" size="sm" :disabled="!available" @click="emit('native', project.id)">原生会话</BButton>
            </div>
          </div>
          <p v-else class="muted">尚未添加项目。</p>
          <PlatformGovernanceSettings v-if="projects.length" mode="projects" :projects="projects" :agents="agents" :available="available" />
        </template>

        <template v-else-if="section === 'usage'">
          <UsagePricingSettings :available="available" />
          <PlatformGovernanceSettings mode="budget" :available="available" />
        </template>

        <template v-else-if="section === 'about'">
          <div class="settings-card">
            <div class="settings-row settings-about-brand"><span class="brand-mark" aria-hidden="true">K</span><strong>Kona</strong><span>{{ version }}</span></div>
            <div class="settings-row">
              <div class="settings-row-copy">
                <span>后台连接</span>
                <p v-if="runtime.detail" class="muted">{{ runtime.detail }}</p>
              </div>
              <span role="status">{{ runtimeLabel }}</span>
            </div>
          </div>
          <BButton size="sm" class="settings-reset" :disabled="runtime.state === 'updating' || runtime.state === 'update-pending' && !runtime.canRestart" @click="emit('reconnect')">重新连接</BButton>
        </template>
      </div>
    </BScrollArea>
  </section>
</template>
