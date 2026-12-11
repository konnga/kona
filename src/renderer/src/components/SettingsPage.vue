<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, ref } from 'vue'
import { ArrowLeft, Bot, FolderOpen, Info, Keyboard, Palette, PanelLeft, Settings, ChartColumn, Plus, RefreshCw } from '@lucide/vue'
import { BButton, BScrollArea, BSearchField, BSelectButton, BSlider, BSwitch } from '@buddy-ui/vue'
import type { AgentId, AgentInfo, HistoryMode, Project } from '../../../shared/protocol'
import type { RuntimeStatus } from '../../../shared/runtime'
import AgentSettings from './AgentSettings.vue'
import AppearanceSettings from './AppearanceSettings.vue'
import KeyboardShortcuts from './KeyboardShortcuts.vue'
import type { AppearanceMode, AppearancePreferences } from '../appearance'
const UsagePricingSettings = defineAsyncComponent(() => import('./UsagePricingSettings.vue'))
import { useCurrency } from '../currency'
declare const __KONA_APP_VERSION__: string
const version = __KONA_APP_VERSION__
const currency = useCurrency()
const props = defineProps<{ effectiveTheme: AppearanceMode; agents: AgentInfo[]; detectingAgents: boolean; detectedAgentCount: number | null; projects: Project[]; runtime: RuntimeStatus; available: boolean; error: string }>()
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
const emit = defineEmits<{ close: []; detect: []; agentChanged: []; workbuddy: []; doubao: []; addProject: []; native: [projectId: string]; reconnect: []; reorderAgents: [ids: readonly AgentId[]] }>()
const sections = [
  { id: 'general', label: '通用', icon: Settings, terms: ['货币', '费用', '历史保存', '工作副本', 'currency'] },
  { id: 'appearance', label: '外观', icon: Palette, terms: ['主题', '浅色', '深色', '跟随系统', '强调色', '背景', '前景', '界面字体', '代码字体', '字号', '光标', 'theme', 'light', 'dark', 'font', 'accent'] },
  { id: 'workspace', label: '工作区', icon: PanelLeft, terms: ['导航', '布局', '宽度', '对话栏'] },
  { id: 'shortcuts', label: '键盘快捷键', icon: Keyboard, terms: ['按键', '组合键', '热键', 'keyboard', 'shortcuts'] },
  { id: 'agents', label: 'Agent', icon: Bot, terms: ['代理', '安装', '账号', '模型', '程序', '连接', 'codex', 'claude'] },
  { id: 'projects', label: '项目', icon: FolderOpen, terms: ['路径', '原生会话'] },
  { id: 'usage', label: '用量与价格', icon: ChartColumn, terms: ['额度', '汇率', '价格', '费用', 'token'] },
  { id: 'about', label: '关于', icon: Info, terms: ['版本', '后台', '重新连接'] },
]
const visibleSections = computed(() => {
  const query = search.value.trim().toLocaleLowerCase()
  if (!query) return sections
  return sections.filter(item => [item.label, ...item.terms].some(term => term.toLocaleLowerCase().includes(query)))
})
const isSearching = computed(() => !!search.value.trim())
const heading = ref<HTMLElement>(), scroll = ref<InstanceType<typeof BScrollArea>>()
const title = computed(() => sections.find(item => item.id === section.value)?.label ?? '通用')
async function select(id: string) { section.value = id; search.value = ''; await nextTick(); scroll.value?.scrollTo({ top: 0 }); heading.value?.focus() }
function resetLayout() { workspaceOpen.value = true; navigationCollapsed.value = false; navigationWidth.value = 232; split.value = 58 }
const runtimeLabel = computed(() => ({ connected: '已连接', disconnected: '未连接', 'update-pending': '等待更新', updating: '正在更新', legacy: '需要更新' })[props.runtime.state])
onMounted(() => { heading.value?.focus() })
defineExpose({ select })
</script>
<template>
  <section class="settings-page" aria-label="设置" @keydown.esc="!$event.defaultPrevented && emit('close')">
    <aside class="settings-page-sidebar">
      <div class="settings-sidebar-top">
        <BButton variant="ghost" @click="emit('close')"><ArrowLeft aria-hidden="true" />返回应用</BButton>
      </div>
      <div class="settings-sidebar-search"><BSearchField v-model="search" label="搜索设置" placeholder="搜索设置" hidden-label /></div>
      <BScrollArea label="设置分类" orientation="both" :viewport-attrs="{ role: 'navigation', tabindex: -1 }">
        <div class="settings-page-navigation">
          <BButton v-for="item in visibleSections" :key="item.id" variant="ghost" :aria-current="section === item.id ? 'page' : undefined" @click="select(item.id)"><component :is="item.icon" aria-hidden="true" />{{ item.label }}</BButton>
          <p v-if="isSearching && !visibleSections.length" class="settings-search-empty muted">没有匹配的设置</p>
        </div>
      </BScrollArea>
    </aside>
    <BScrollArea ref="scroll" label="设置内容" class="settings-page-scroll">
      <div class="settings-page-detail">
        <div class="settings-detail-heading">
          <h1 ref="heading" tabindex="-1">{{ title }}</h1>
          <BButton v-if="section === 'agents'" size="sm" :disabled="!available || detectingAgents" :aria-busy="detectingAgents" @click="emit('detect')">
            <RefreshCw aria-hidden="true" />{{ detectingAgents ? '检测中…' : '检测本机 Agent' }}
          </BButton>
        </div>
        <p v-if="error" class="inspection-error" role="alert">{{ error }}</p>
        <template v-if="section === 'general'">
          <div class="settings-card">
            <div class="settings-row"><span>费用换算货币</span><BSelectButton v-model="currency.preference.value" label="费用换算货币" :options="currency.options.value" :disabled="currency.saving.value" /></div>
            <div class="settings-row"><span>新会话历史保存</span><BSelectButton v-model="historyMode" label="新会话历史保存" :options="[{ value: 'native', label: '由 Agent 保存' }, { value: 'local', label: '同时保留 Kona 运行记录' }]" /></div>
            <div class="settings-row"><span>新会话使用独立工作副本</span><BSwitch v-model="isolated" label="新会话使用独立工作副本" /></div>
          </div>
          <p v-if="currency.error.value" role="alert" class="inspection-error">{{ currency.error.value }}</p>
        </template>
        <AppearanceSettings v-else-if="section === 'appearance'" v-model:theme="theme" v-model:preferences="appearance" :effective-theme="effectiveTheme" />
        <KeyboardShortcuts v-else-if="section === 'shortcuts'" />
        <template v-else-if="section === 'workspace'">
          <div class="settings-card">
            <div class="settings-row"><span>展开会话导航</span><BSwitch :model-value="!navigationCollapsed" label="展开会话导航" @update:model-value="navigationCollapsed = !$event" /></div>
            <div class="settings-row"><span>展开桌面工作区</span><BSwitch v-model="workspaceOpen" label="展开桌面工作区" /></div>
            <div class="settings-row settings-row-slider"><BSlider v-model="split" label="对话栏宽度" :min="30" :max="75" :step="1" :value-text="`${Math.round(split)}%`" /></div>
          </div>
          <BButton size="sm" class="settings-reset" @click="resetLayout">恢复默认布局</BButton>
        </template>
        <AgentSettings v-else-if="section === 'agents'" :agents="agents" :available="available" :detected-count="detectedAgentCount" @changed="emit('agentChanged')" @workbuddy="emit('workbuddy')" @doubao="emit('doubao')" @reorder-agents="emit('reorderAgents', $event)" />
        <template v-else-if="section === 'projects'">
          <div class="settings-project-actions"><BButton size="sm" :disabled="!available" @click="emit('addProject')"><Plus aria-hidden="true" />添加项目</BButton></div>
          <div v-if="projects.length" class="settings-card">
            <div v-for="project in projects" :key="project.id" class="settings-row settings-project"><div><strong>{{ project.name }}</strong><span>{{ project.path }}</span></div><BButton variant="ghost" size="sm" :disabled="!available" @click="emit('native', project.id)">原生会话</BButton></div>
          </div>
          <p v-else class="muted">尚未添加项目。</p>
        </template>
        <UsagePricingSettings v-else-if="section === 'usage'" :available="available" />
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
