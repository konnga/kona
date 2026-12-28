<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch, type Component } from 'vue'
import { ArrowLeft, Bell, Bot, ChartColumn, ClipboardCheck, Download, FolderOpen, Globe, Info, Keyboard, Palette, PanelLeft, Plus, RefreshCw, RotateCcw, Server, Settings, ShieldCheck, Terminal, Upload, Volume2 } from '@lucide/vue'
import { BButton, BScrollArea, BSearchField, BSegmentedControl, BSelectButton, BSlider, BSwitch } from '@buddy-ui/vue'
import type { AgentId, AgentInfo, HistoryMode, Project } from '@kona/shared/protocol'
import type { GitEnvironment } from '@kona/shared/desktop'
import type { RuntimeStatus } from '@kona/shared/runtime'
import { DEFAULT_PLATFORM_SETTINGS, type PlatformSettings } from '@kona/shared/platform-governance'
import AgentSettings from './AgentSettings.vue'
import ModelProvidersSettings from './ModelProvidersSettings.vue'
import AppearanceSettings from './AppearanceSettings.vue'
import BrandMark from './BrandMark.vue'
import KeyboardShortcuts from './KeyboardShortcuts.vue'
import LanguageTripStage, { type LanguageTripState } from './LanguageTripStage.vue'
import PlatformGovernanceSettings from './PlatformGovernanceSettings.vue'
import RuntimeStatusBanner from './RuntimeStatusBanner.vue'
import AppUpdateSection from './AppUpdateSection.vue'
import { useAppUpdate } from '../composables/use-app-update'
import { sanitizeAppearance, type AppearanceMode, type AppearancePreferences } from '../appearance'
import { useCurrency } from '../currency'
import { useI18n, t, liveI18n, type LocaleId } from '../i18n'
import { isLocalePreference } from '@kona/shared/i18n'
import { useAppToast } from '../toast'
import { useAppMessage } from '../message'
import { playNotificationCue } from '../sound'
import { platformSettingsSaving, platformSettingsState, savePlatformSettings } from '../platform-governance'
import {
  sanitizeWorkbenchPreferences,
  workbenchPreferences,
  type DefaultWorkspaceView,
  type DiffViewMode,
  type EditorAutoSaveMode,
  type EditorTabSize,
  type KeepAwakeMode,
  type LinkRoutingMode,
  type SendShortcutMode,
  type TerminalCursorStyle,
  type TerminalScrollbackLines,
} from '../workbench-preferences'

const UsagePricingSettings = defineAsyncComponent(() => import('./UsagePricingSettings.vue'))

declare const __KONA_APP_VERSION__: string
const version = __KONA_APP_VERSION__
const appUpdate = useAppUpdate()
const currency = useCurrency()
const i18n = useI18n()
const toast = useAppToast()
const message = useAppMessage()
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
const languageCardWrap = ref<HTMLElement>()
const providersSettings = ref<InstanceType<typeof ModelProvidersSettings>>()
const languageTrip = ref<LanguageTripState | null>(null)
const languageTripMaxHeight = ref(114)
const localeTransitioning = ref(false)
let languageTripSeq = 0
let languageTripTimer: number | undefined
let localeTransitionTimer: number | undefined

function prefersReducedMotion(): boolean {
  if (workbenchPreferences.reducedMotion) return true
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
}

function measureLanguageTripHeadroom() {
  const wrap = languageCardWrap.value
  const root = detailRoot.value
  if (!wrap || !root) return
  const cardTop = wrap.getBoundingClientRect().top
  let ceiling = root.getBoundingClientRect().top + 6
  for (const blocker of root.querySelectorAll<HTMLElement>('.runtime-banner, .settings-search-results')) {
    const bottom = blocker.getBoundingClientRect().bottom + 6
    if (bottom > ceiling && bottom < cardTop) ceiling = bottom
  }
  const available = Math.floor(cardTop - ceiling)
  languageTripMaxHeight.value = Math.max(56, Math.min(116, available))
}

async function triggerLanguageTrip(nextLocale: LocaleId, localeChanged: boolean) {
  if (prefersReducedMotion()) return
  await nextTick()
  measureLanguageTripHeadroom()

  if (localeChanged) {
    localeTransitioning.value = false
    window.clearTimeout(localeTransitionTimer)
    await nextTick()
    localeTransitioning.value = true
    localeTransitionTimer = window.setTimeout(() => {
      localeTransitioning.value = false
    }, 520)
  }

  window.clearTimeout(languageTripTimer)
  languageTrip.value = { id: ++languageTripSeq, locale: nextLocale }
  languageTripTimer = window.setTimeout(() => {
    languageTrip.value = null
  }, 3800)
}

async function handleLanguagePreferenceChange(value: string) {
  if (!isLocalePreference(value) || value === i18n.preference.value) return
  const previousLocale = i18n.locale.value
  i18n.saving.value = true
  i18n.error.value = ''
  try {
    await i18n.setLocalePreference(value)
    const nextLocale = i18n.locale.value
    void triggerLanguageTrip(nextLocale, nextLocale !== previousLocale)
  } catch {
    i18n.error.value = t('语言设置保存失败，请重试')
  } finally {
    i18n.saving.value = false
  }
}
const emit = defineEmits<{
  close: []
  detect: []
  agentChanged: []
  workbuddy: []
  doubao: []
  addProject: []
  removeProject: [projectId: string]
  native: [projectId: string]
  reconnect: []
  restartRuntime: []
  reorderAgents: [ids: readonly AgentId[]]
}>()

interface SectionItem {
  id: string
  label: string
  icon: Component
  terms: string[]
}

interface SectionGroup {
  id: string
  label: string
  items: SectionItem[]
}

const sectionGroups: SectionGroup[] = liveI18n(() => ([
  {
    id: 'app',
    label: t('应用'),
    items: [
      { id: 'general', label: t('通用'), icon: Settings, terms: ['语言', 'language', 'locale', 'english', '中文', '日本語', '한국어', '繁體', '货币', '费用', '历史保存', '工作副本', 'currency', '发送', '回车', '快捷键', '思考', '工具过程', '防休眠', 'caffeinate', 'awake', '链接', '浏览器', '自动归档', 'archive', 'worktree', '提示词', '片段', 'snippet'] },
      { id: 'appearance', label: t('外观'), icon: Palette, terms: ['主题', '浅色', '深色', '跟随系统', '强调色', '背景', '前景', '界面字体', '代码字体', '字号', '光标', '预设', '密度', '缩放', 'zoom', '动画', '动态效果', '额度', '连字', '对比度', '终端配色', '导入', '导出', 'theme', 'light', 'dark', 'font', 'accent', 'preset', 'density', 'ligature'] },
      { id: 'notifications', label: t('通知'), icon: Bell, terms: ['通知', '提醒', '桌面通知', '提示音', '声音', '音效', 'sound', 'webhook', '飞书', 'slack', '推送'] },
      { id: 'shortcuts', label: t('键盘快捷键'), icon: Keyboard, terms: ['按键', '组合键', '热键', '命令面板', 'keyboard', 'shortcuts'] },
    ],
  },
  {
    id: 'workbench',
    label: t('工作台'),
    items: [
      { id: 'workspace', label: t('工作区'), icon: PanelLeft, terms: ['导航', '布局', '宽度', '对话栏', '自动换行', '行号', '差异', 'diff', '分栏', '统一', '文件', '默认视图', '自动保存', '缩进', 'tab', '换行', '编辑器'] },
      { id: 'terminal', label: t('终端与 Git'), icon: Terminal, terms: ['终端', 'terminal', 'shell', 'zsh', 'bash', 'fish', '光标样式', '回滚', 'scrollback', '分支前缀', 'worktree', 'git'] },
      { id: 'projects', label: t('项目'), icon: FolderOpen, terms: ['路径', '原生会话', '添加项目', '审批', '覆盖', 'worktree', 'worktreeinclude', '初始化', 'setup'] },
      { id: 'governance', label: t('治理与巡检'), icon: ClipboardCheck, terms: ['门禁', '验证', 'typecheck', 'test', '定时', '巡检', 'schedule', 'cron'] },
    ],
  },
  {
    id: 'agent-billing',
    label: t('Agent 与计费'),
    items: [
      { id: 'agents', label: 'Agent', icon: Bot, terms: ['代理', '安装', '账号', '模型', '程序', '连接', 'codex', 'claude', '记忆', '隔离', '隐藏', '停用'] },
      { id: 'providers', label: t('模型供应商'), icon: Server, terms: ['模型供应商', '供应商', '自定义模型', 'provider', 'api', 'openai', 'anthropic', 'deepseek', 'openrouter', 'ollama', 'glm', 'kimi', 'minimax', 'base url', '中转', 'cc-switch', '导入'] },
      { id: 'security', label: t('审批与协作'), icon: ShieldCheck, terms: ['审批', '策略', '只读', '自动放行', '信任命令', '高危', '编排', 'mcp', '限流', '备用账号', 'review', 'code review', '协作', '自动化'] },
      { id: 'usage', label: t('用量与价格'), icon: ChartColumn, terms: ['额度', '汇率', '价格', '费用', 'token', '预算', '上限', '单会话', '预警'] },
    ],
  },
  {
    id: 'system',
    label: t('系统'),
    items: [
      { id: 'network', label: t('网络与远程'), icon: Globe, terms: ['网络', '伴侣', '手机', '移动', 'companion', '局域网', 'ssh', '远程', '主机', 'remote'] },
      { id: 'about', label: t('关于'), icon: Info, terms: ['版本', '更新', '升级', '检查更新', 'update', 'release', 'git', '后台', '重新连接', '备份', '导入', '导出', '数据目录', '迁移'] },
    ],
  },
]))

const sections = computed(() => sectionGroups.flatMap(group => group.items))

interface SettingEntry {
  id: string
  section: string
  sectionLabel: string
  label: string
  terms: string[]
}

const settingEntries: SettingEntry[] = liveI18n(() => ([
  { id: 'general-language', section: 'general', sectionLabel: t('通用'), label: t('语言'), terms: ['language', 'locale', '语言', '简体中文', 'english', '日本語', '한국어'] },
  { id: 'general-send-shortcut', section: 'general', sectionLabel: t('通用'), label: t('发送消息快捷键'), terms: ['enter', 'command', 'ctrl', '发送', '换行', '回车'] },
  { id: 'general-expand-process', section: 'general', sectionLabel: t('通用'), label: t('默认展开思考与工具过程'), terms: ['思考', '推理', '工具调用', '展开', '折叠'] },
  { id: 'general-keep-awake', section: 'general', sectionLabel: t('通用'), label: t('防休眠（Keep Awake）'), terms: ['防休眠', '休眠', '睡眠', 'caffeinate', 'awake', '保持唤醒'] },
  { id: 'general-link-routing', section: 'general', sectionLabel: t('通用'), label: t('外部链接打开方式'), terms: ['链接', '浏览器', '内置浏览器', '系统浏览器', 'link'] },
  { id: 'general-currency', section: 'general', sectionLabel: t('通用'), label: t('费用换算货币'), terms: ['currency', '货币', '汇率', '人民币', '美元'] },
  { id: 'general-history-mode', section: 'general', sectionLabel: t('通用'), label: t('新会话历史保存'), terms: ['历史', '保存', 'native', 'local'] },
  { id: 'general-isolated', section: 'general', sectionLabel: t('通用'), label: t('新会话使用独立工作副本'), terms: ['worktree', '独立工作副本', '隔离', 'git'] },
  { id: 'general-auto-archive', section: 'general', sectionLabel: t('通用'), label: t('空闲会话自动归档'), terms: ['归档', '自动归档', 'archive', '清理', '过期'] },
  { id: 'general-snippets', section: 'general', sectionLabel: t('通用'), label: t('常用提示词片段'), terms: ['提示词', '片段', 'snippet', '模板'] },
  { id: 'general-notifications', section: 'notifications', sectionLabel: t('通知'), label: t('后台会话完成与确认提醒'), terms: ['通知', '提醒', '桌面通知', '权限', '后台'] },
  { id: 'general-sound', section: 'notifications', sectionLabel: t('通知'), label: t('通知提示音效'), terms: ['声音', '音效', '提示音', 'sound', 'audio', '铃声'] },
  { id: 'general-webhook', section: 'notifications', sectionLabel: t('通知'), label: t('外部通知 Webhook（飞书 / Slack）'), terms: ['webhook', '通知', '飞书', 'slack', '推送'] },
  { id: 'agents-isolate-memory', section: 'agents', sectionLabel: 'Agent', label: t('隔离外部 CLI 自动记忆'), terms: ['记忆', 'memory', 'claude', 'codex', '隔离', '串味'] },
  { id: 'general-approval-policy', section: 'security', sectionLabel: t('审批与协作'), label: t('统一审批策略与信任命令规则'), terms: ['审批', '策略', '只读', '自动放行', '信任命令', '高危'] },
  { id: 'general-orchestration-automation', section: 'security', sectionLabel: t('审批与协作'), label: t('多 Agent 协作自动化（编排 MCP / 自动切账号 / 自动评审）'), terms: ['编排', 'mcp', '限流', '备用账号', 'code review', '评审', '协作', '自动化'] },
  { id: 'projects-approval-override', section: 'projects', sectionLabel: t('项目'), label: t('项目级审批策略覆盖'), terms: ['项目审批', '审批覆盖', '权限', '策略'] },
  { id: 'projects-worktree-setup', section: 'projects', sectionLabel: t('项目'), label: t('Worktree 环境初始化（.worktreeinclude + setup 脚本）'), terms: ['worktree', 'worktreeinclude', '初始化', 'setup', 'env'] },
  { id: 'projects-gates', section: 'governance', sectionLabel: t('治理与巡检'), label: t('项目质量门禁（Verification Gates）'), terms: ['门禁', '验证', 'typecheck', 'test', '自动修复'] },
  { id: 'projects-schedules', section: 'governance', sectionLabel: t('治理与巡检'), label: t('定时巡检任务'), terms: ['定时', '巡检', 'schedule', 'cron'] },
  { id: 'usage-budget', section: 'usage', sectionLabel: t('用量与价格'), label: t('费用预算护栏与单会话/日/月上限'), terms: ['预算', '上限', '单会话', '预警', 'budget'] },
  { id: 'general-companion', section: 'network', sectionLabel: t('网络与远程'), label: t('移动 / Web 审批伴侣（局域网）'), terms: ['伴侣', '手机', '移动', 'companion', '局域网', '审批'] },
  { id: 'general-remote-hosts', section: 'network', sectionLabel: t('网络与远程'), label: t('远程执行主机（SSH）'), terms: ['ssh', '远程', '主机', 'remote', 'worktree'] },
  { id: 'appearance-mode', section: 'appearance', sectionLabel: t('外观'), label: t('主题模式（跟随系统 / 浅色 / 深色）'), terms: ['浅色', '深色', '跟随系统', 'theme', 'light', 'dark'] },
  { id: 'appearance-presets', section: 'appearance', sectionLabel: t('外观'), label: t('主题预设与自定义方案'), terms: ['预设', '暖纸', '暗夜蓝', 'oled', '高对比', '自定义主题'] },
  { id: 'appearance-accent', section: 'appearance', sectionLabel: t('外观'), label: t('强调色'), terms: ['accent', '主色', '颜色', 'hex'] },
  { id: 'appearance-background', section: 'appearance', sectionLabel: t('外观'), label: t('背景色'), terms: ['background', '背景', '颜色'] },
  { id: 'appearance-foreground', section: 'appearance', sectionLabel: t('外观'), label: t('前景色'), terms: ['foreground', '前景', '文字颜色'] },
  { id: 'appearance-ui-font', section: 'appearance', sectionLabel: t('外观'), label: t('界面字体'), terms: ['ui font', '字体', '自定义字体'] },
  { id: 'appearance-code-font', section: 'appearance', sectionLabel: t('外观'), label: t('代码字体'), terms: ['code font', '等宽字体', 'monospace'] },
  { id: 'appearance-code-ligatures', section: 'appearance', sectionLabel: t('外观'), label: t('代码连字'), terms: ['ligatures', '连字', '字体'] },
  { id: 'appearance-terminal-theme', section: 'appearance', sectionLabel: t('外观'), label: t('终端配色'), terms: ['terminal theme', '终端配色', '配色'] },
  { id: 'appearance-contrast', section: 'appearance', sectionLabel: t('外观'), label: t('对比度'), terms: ['contrast', '层次', '可读性'] },
  { id: 'appearance-density', section: 'appearance', sectionLabel: t('外观'), label: t('界面密度'), terms: ['紧凑', '舒适', '宽松', 'density', '间距'] },
  { id: 'appearance-ui-zoom', section: 'appearance', sectionLabel: t('外观'), label: t('界面缩放'), terms: ['zoom', '缩放', '放大', '缩小', '比例'] },
  { id: 'appearance-ui-font-size', section: 'appearance', sectionLabel: t('外观'), label: t('界面字号'), terms: ['字号', '字体大小'] },
  { id: 'appearance-code-font-size', section: 'appearance', sectionLabel: t('外观'), label: t('代码字号'), terms: ['代码字号', '字体大小'] },
  { id: 'appearance-usage-display', section: 'appearance', sectionLabel: t('外观'), label: t('状态栏额度显示（剩余 / 已用）'), terms: ['额度', '剩余', '已用', 'usage', '百分比'] },
  { id: 'appearance-reduced-motion', section: 'appearance', sectionLabel: t('外观'), label: t('减少动态效果'), terms: ['动画', '动效', 'motion', 'reduced motion', '省电'] },
  { id: 'appearance-pointer-cursors', section: 'appearance', sectionLabel: t('外观'), label: t('交互控件使用指针光标'), terms: ['光标', 'cursor', '指针'] },
  { id: 'workspace-nav', section: 'workspace', sectionLabel: t('工作区'), label: t('展开会话导航'), terms: ['导航', '侧边栏', '布局'] },
  { id: 'workspace-open', section: 'workspace', sectionLabel: t('工作区'), label: t('展开桌面工作区'), terms: ['工作区', '右栏', '布局'] },
  { id: 'workspace-default-view', section: 'workspace', sectionLabel: t('工作区'), label: t('新会话默认工作区视图'), terms: ['默认视图', '文件', '变更', '终端', '收起'] },
  { id: 'workspace-split', section: 'workspace', sectionLabel: t('工作区'), label: t('对话栏宽度'), terms: ['宽度', '分栏', '比例'] },
  { id: 'workspace-code-wrap', section: 'workspace', sectionLabel: t('工作区'), label: t('代码默认自动换行'), terms: ['自动换行', 'wrap', '代码'] },
  { id: 'workspace-code-line-numbers', section: 'workspace', sectionLabel: t('工作区'), label: t('代码编辑器显示行号'), terms: ['行号', 'line numbers', '编辑器'] },
  { id: 'workspace-editor-autosave', section: 'workspace', sectionLabel: t('工作区'), label: t('编辑器自动保存'), terms: ['自动保存', 'autosave', '编辑器'] },
  { id: 'workspace-editor-tab-size', section: 'workspace', sectionLabel: t('工作区'), label: t('代码缩进宽度（2 / 4 空格）'), terms: ['缩进', 'tab', '空格', 'indent'] },
  { id: 'workspace-editor-newline', section: 'workspace', sectionLabel: t('工作区'), label: t('保存时自动补末尾换行'), terms: ['换行', 'newline', 'eof', '末尾'] },
  { id: 'workspace-diff-mode', section: 'workspace', sectionLabel: t('工作区'), label: t('默认差异视图'), terms: ['diff', '差异', '分栏', '统一'] },
  { id: 'workspace-terminal-cursor', section: 'terminal', sectionLabel: t('终端与 Git'), label: t('内置终端光标样式'), terms: ['终端', '光标', 'cursor', '块状', '竖线'] },
  { id: 'workspace-terminal-scrollback', section: 'terminal', sectionLabel: t('终端与 Git'), label: t('内置终端回滚行数'), terms: ['终端', '回滚', 'scrollback', '缓冲'] },
  { id: 'workspace-terminal-shell', section: 'terminal', sectionLabel: t('终端与 Git'), label: t('自定义默认 Shell 路径'), terms: ['shell', 'zsh', 'bash', 'fish', '终端'] },
  { id: 'workspace-worktree-prefix', section: 'terminal', sectionLabel: t('终端与 Git'), label: t('Worktree 默认分支前缀'), terms: ['worktree', '分支前缀', 'branch', 'git'] },
  { id: 'providers-custom', section: 'providers', sectionLabel: t('模型供应商'), label: t('自定义模型供应商与 API Key 管理'), terms: ['模型供应商', '供应商', '自定义模型', 'provider', 'api', 'base url', 'openai', 'anthropic', 'deepseek', 'openrouter', 'ollama', 'glm', 'kimi'] },
  { id: 'about-update', section: 'about', sectionLabel: t('关于'), label: t('软件更新与自动检查'), terms: ['更新', '升级', '版本', '检查更新', '预发布', 'update', 'release', 'prerelease'] },
  { id: 'about-git', section: 'about', sectionLabel: t('关于'), label: t('Git 运行环境与安装引导'), terms: ['git', '版本', '运行环境', '安装', 'xcode', '命令行'] },
  { id: 'about-data-backup', section: 'about', sectionLabel: t('关于'), label: t('本地数据目录与全量配置备份导出/导入'), terms: ['数据目录', '备份', '导出', '导入', 'backup', 'json', '迁移'] },
]))

const visibleGroups = computed(() => {
  const query = search.value.trim().toLocaleLowerCase()
  if (!query) return sectionGroups
  return sectionGroups
    .map(group => {
      if (group.label.toLocaleLowerCase().includes(query)) return group
      const items = group.items.filter(item =>
        [item.label, ...item.terms].some(term => term.toLocaleLowerCase().includes(query)),
      )
      return items.length ? { ...group, items } : null
    })
    .filter((group): group is SectionGroup => Boolean(group))
})

const visibleSections = computed(() => visibleGroups.value.flatMap(group => group.items))

const matchedSettings = computed(() => {
  const query = search.value.trim().toLocaleLowerCase()
  if (!query) return []
  return settingEntries.filter(entry =>
    [entry.label, entry.sectionLabel, ...entry.terms].some(term => term.toLocaleLowerCase().includes(query)),
  ).slice(0, 8)
})

const isSearching = computed(() => !!search.value.trim())
const heading = ref<HTMLElement>(), scroll = ref<InstanceType<typeof BScrollArea>>()
const title = computed(() => sections.value.find(item => item.id === section.value)?.label ?? t('通用'))
const gitEnv = ref<GitEnvironment | null>(null)
const gitEnvLoading = ref(false)
const installingGitClt = ref(false)
async function loadGitEnv(manual = false) {
  if (gitEnvLoading.value || !window.desktop?.gitEnvironment) return
  gitEnvLoading.value = true
  const msgId = 'settings:git-env'
  if (manual) message.loading(t('正在检测 Git 环境…'), { id: msgId })
  try {
    const result = await window.desktop.gitEnvironment()
    gitEnv.value = result
    if (manual) {
      if (result.installed) {
        message.success(t('已检测到 Git{0}', { 0: result.version ? ` ${result.version}` : '' }), { id: msgId, duration: 2800 })
      } else {
        message.info(t('仍未检测到 Git，安装完成后请再次检测'), { id: msgId, duration: 3500 })
      }
    }
  } catch {
    gitEnv.value = { installed: false, version: null, path: null, canInstallClt: isMac }
    if (manual) message.error(t('检测 Git 环境失败'), { id: msgId, duration: 4000, closable: true })
  } finally {
    gitEnvLoading.value = false
  }
}
async function installGitClt() {
  if (installingGitClt.value || !window.desktop?.installGitClt) return
  installingGitClt.value = true
  const msgId = 'settings:git-clt'
  message.loading(t('正在唤起命令行工具安装向导…'), { id: msgId })
  try {
    const result = await window.desktop.installGitClt()
    if (result.ok) message.info(result.message, { id: msgId, duration: 4500 })
    else message.error(result.message, { id: msgId, duration: 4500, closable: true })
  } catch (cause) {
    message.error(cause instanceof Error ? cause.message : t('无法唤起命令行工具安装向导'), { id: msgId, duration: 4000, closable: true })
  } finally {
    installingGitClt.value = false
  }
}
function openGitDownload() {
  void window.desktop?.openExternal('https://git-scm.com/downloads')
}
watch(section, value => {
  if (value === 'about' && !gitEnv.value) void loadGitEnv()
}, { immediate: true })

const sendShortcutOptions: { value: SendShortcutMode; label: string }[] = [
  { value: 'enter', label: 'Enter' },
  { value: 'mod-enter', label: isMac ? '⌘Enter' : 'Ctrl+Enter' },
]

const diffViewOptions: { value: DiffViewMode; label: string }[] = liveI18n(() => ([
  { value: 'unified', label: t('统一视图') },
  { value: 'split', label: t('分栏对比') },
]))

const defaultWorkspaceOptions: { value: DefaultWorkspaceView; label: string }[] = liveI18n(() => ([
  { value: 'closed', label: t('收起') },
  { value: 'files', label: t('文件') },
  { value: 'commit', label: t('变更') },
  { value: 'terminal', label: t('终端') },
]))

const keepAwakeOptions: { value: KeepAwakeMode; label: string }[] = liveI18n(() => ([
  { value: 'off', label: t('关闭') },
  { value: 'running', label: t('运行时保持') },
  { value: 'always', label: t('始终唤醒') },
]))

const linkRoutingOptions: { value: LinkRoutingMode; label: string }[] = liveI18n(() => ([
  { value: 'builtin', label: t('Kona 内置浏览器') },
  { value: 'system', label: t('系统默认浏览器') },
]))

const editorAutoSaveOptions: { value: EditorAutoSaveMode; label: string }[] = liveI18n(() => ([
  { value: 'off', label: t('关闭') },
  { value: 'delay', label: t('停止输入 1 秒后') },
]))

const editorTabSizeOptions: { value: string; label: string }[] = liveI18n(() => ([
  { value: '2', label: t('2 空格') },
  { value: '4', label: t('4 空格') },
]))

const terminalCursorOptions: { value: TerminalCursorStyle; label: string }[] = liveI18n(() => ([
  { value: 'block', label: t('块状') },
  { value: 'bar', label: t('竖线') },
  { value: 'underline', label: t('下划线') },
]))

const terminalScrollbackOptions: { value: string; label: string }[] = liveI18n(() => ([
  { value: '1000', label: t('1000 行') },
  { value: '5000', label: t('5000 行') },
  { value: '10000', label: t('10000 行') },
]))

function updateEditorTabSize(value: string) {
  const num = Number(value)
  if (num === 2 || num === 4) workbenchPreferences.editorTabSize = num as EditorTabSize
}

function updateTerminalScrollback(value: string) {
  const num = Number(value)
  if (num === 1000 || num === 5000 || num === 10000) {
    workbenchPreferences.terminalScrollback = num as TerminalScrollbackLines
  }
}

function testNotificationSound() {
  playNotificationCue('complete')
}

async function setAutoArchiveDays(value: string) {
  const days = Number(value)
  const next = structuredClone(platformSettingsState.value)
  next.autoArchiveDays = Number.isFinite(days) && days > 0 ? Math.min(365, Math.round(days)) : null
  try {
    await savePlatformSettings(next)
    toast.notify({
      title: next.autoArchiveDays ? t('已启用 {0} 天空闲自动归档', { 0: next.autoArchiveDays }) : t('已关闭空闲会话自动归档'),
      tone: 'success',
      duration: 2500,
    })
  } catch (cause) {
    toast.notify({ title: cause instanceof Error ? cause.message : t('保存自动归档设置失败'), tone: 'error', duration: 3500 })
  }
}

const backupInput = ref<HTMLInputElement>()

async function openLocalDataDirectory() {
  try {
    const dir = await window.desktop?.openDataDirectory?.()
    if (dir) toast.notify({ title: t('已打开本地数据目录'), description: dir, duration: 3000 })
  } catch (cause) {
    toast.notify({ title: cause instanceof Error ? cause.message : t('无法打开本地数据目录'), tone: 'error', duration: 3500 })
  }
}

function exportSettingsBackup() {
  const sanitizedPlatform = structuredClone(platformSettingsState.value)
  sanitizedPlatform.webhook.url = ''
  const payload = {
    schema: 'kona-settings-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    theme: theme.value,
    localePreference: i18n.preference.value,
    appearance: structuredClone(appearance.value),
    workbenchPreferences: { ...workbenchPreferences },
    platformSettings: sanitizedPlatform,
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `kona-settings-${new Date().toISOString().slice(0, 10)}.json`
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
  toast.notify({ title: t('已导出脱敏配置备份'), description: t('Webhook 地址已自动脱敏'), tone: 'success', duration: 3500 })
}

async function importSettingsBackup(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    const parsed = JSON.parse(await file.text()) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(t('无效的 JSON 配置文件。'))
    }
    const prevTheme = theme.value
    const prevAppearance = structuredClone(appearance.value)
    const prevWorkbench = { ...workbenchPreferences }
    let appliedCount = 0
    if (parsed.theme === 'system' || parsed.theme === 'light' || parsed.theme === 'dark') {
      theme.value = parsed.theme
      appliedCount++
    }
    if (isLocalePreference(parsed.localePreference)) {
      await i18n.setLocalePreference(parsed.localePreference)
      appliedCount++
    }
    if (parsed.appearance && typeof parsed.appearance === 'object') {
      appearance.value = sanitizeAppearance(parsed.appearance)
      appliedCount++
    }
    if (parsed.workbenchPreferences && typeof parsed.workbenchPreferences === 'object') {
      Object.assign(workbenchPreferences, sanitizeWorkbenchPreferences(parsed.workbenchPreferences))
      appliedCount++
    }
    if (parsed.platformSettings && typeof parsed.platformSettings === 'object' && props.available) {
      const incoming = parsed.platformSettings as Partial<PlatformSettings>
      const merged: PlatformSettings = {
        ...structuredClone(DEFAULT_PLATFORM_SETTINGS),
        ...structuredClone(platformSettingsState.value),
        ...incoming,
        webhook: {
          ...platformSettingsState.value.webhook,
          ...(incoming.webhook ?? {}),
          url: incoming.webhook?.url?.trim() ? incoming.webhook.url : platformSettingsState.value.webhook.url,
        },
      }
      await savePlatformSettings(merged)
      appliedCount++
    }
    if (!appliedCount) throw new Error(t('文件中未找到可识别的 Kona 配置字段。'))
    toast.notify({
      title: t('配置备份已导入'),
      description: t('已恢复 {0} 组配置', { 0: appliedCount }),
      tone: 'success',
      duration: 5000,
      action: { label: t('撤销'), altText: t('撤销导入配置备份') },
      onAction: () => {
        theme.value = prevTheme
        appearance.value = prevAppearance
        Object.assign(workbenchPreferences, prevWorkbench)
      },
    })
  } catch (cause) {
    toast.notify({ title: t('导入配置失败'), description: cause instanceof Error ? cause.message : t('请检查文件格式'), tone: 'error', duration: 4000 })
  }
}

const layoutAtDefault = computed(() =>
  workspaceOpen.value === true
  && navigationCollapsed.value === false
  && navigationWidth.value === 232
  && Math.round(split.value) === 58
  && workbenchPreferences.defaultWorkspaceView === 'closed',
)

let highlightTimer: ReturnType<typeof setTimeout> | undefined
let highlightedNode: HTMLElement | null = null
let contentScrollTimer: number | undefined

function clearContentScrolling() {
  window.clearTimeout(contentScrollTimer)
  contentScrollTimer = undefined
  detailRoot.value?.removeAttribute('data-scrolling')
}

function handleContentScroll() {
  const detail = detailRoot.value
  if (!detail) return
  if (!detail.hasAttribute('data-scrolling')) detail.setAttribute('data-scrolling', '')
  window.clearTimeout(contentScrollTimer)
  contentScrollTimer = window.setTimeout(() => {
    contentScrollTimer = undefined
    detailRoot.value?.removeAttribute('data-scrolling')
  }, 140)
}

async function select(id: string) {
  clearContentScrolling()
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
    title: t('工作区布局已恢复默认'),
    duration: 5000,
    action: { label: t('撤销'), altText: t('撤销恢复默认布局') },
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
    title: t('对话栏宽度已重置为 58%'),
    duration: 4000,
    action: { label: t('撤销'), altText: t('撤销重置对话栏宽度') },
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
  connected: t('已连接'),
  disconnected: t('未连接'),
  'update-pending': t('等待更新'),
  updating: t('正在更新'),
  legacy: t('需要更新'),
})[props.runtime.state])

onMounted(() => { heading.value?.focus() })
onBeforeUnmount(() => {
  clearContentScrolling()
  clearTimeout(highlightTimer)
  window.clearTimeout(languageTripTimer)
  window.clearTimeout(localeTransitionTimer)
})
defineExpose({ select })
</script>

<template>
  <section class="settings-page" :data-locale-transitioning="localeTransitioning || undefined" :aria-label="t('设置')" @keydown.esc="handleEscape" @keydown="handlePageKeydown">
    <aside class="settings-page-sidebar">
      <div class="settings-sidebar-top">
        <BButton variant="ghost" @click="emit('close')"><ArrowLeft aria-hidden="true" />{{ t('返回应用') }}</BButton>
      </div>
      <div ref="searchField" class="settings-sidebar-search">
        <BSearchField v-model="search" :label="t('搜索设置')" :placeholder="t('搜索设置')" hidden-label />
      </div>
      <BScrollArea :label="t('设置分类')" orientation="both" class="settings-nav-scroll" :viewport-attrs="{ role: 'navigation', tabindex: -1 }">
        <div class="settings-page-navigation" @keydown="handleNavKeydown">
          <div v-for="group in visibleGroups" :key="group.id" class="settings-nav-group">
            <p class="settings-nav-group-label">{{ group.label }}</p>
            <BButton v-for="item in group.items" :key="item.id" variant="ghost" :aria-current="section === item.id ? 'page' : undefined" @click="select(item.id)">
              <component :is="item.icon" aria-hidden="true" />{{ item.label }}<span v-if="item.id === 'about' && appUpdate.hasUpdate.value" class="settings-nav-update-dot" aria-hidden="true" />
            </BButton>
          </div>
          <p v-if="isSearching && !visibleSections.length" class="settings-search-empty muted">{{ t('没有匹配的设置') }}</p>
        </div>
      </BScrollArea>
    </aside>
    <div class="settings-page-main">
      <div class="settings-page-drag-region" aria-hidden="true" />
      <BScrollArea ref="scroll" :label="t('设置内容')" class="settings-page-scroll" @scroll="handleContentScroll">
        <div ref="detailRoot" class="settings-page-detail">
        <section v-if="isSearching && matchedSettings.length" class="settings-search-results" :aria-label="t('匹配的设置项')">
          <h2 class="settings-group-title">{{ t('直达设置项') }}</h2>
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
          <BButton v-if="section === 'agents'" size="sm" :loading="detectingAgents" :disabled="!available" @click="emit('detect')">
            <RefreshCw v-if="!detectingAgents" aria-hidden="true" />{{ detectingAgents ? t('检测中…') : t('检测本机 Agent') }}
          </BButton>
          <div v-else-if="section === 'providers'" class="settings-detail-heading-actions">
            <BButton variant="ghost" size="sm" :disabled="!available" @click="providersSettings?.openImport()">
              <Download aria-hidden="true" />{{ t('导入 cc-switch') }}
            </BButton>
            <BButton
              variant="primary"
              size="sm"
              :disabled="!available || !providersSettings?.canCreate"
              :title="providersSettings?.createDisabledReason || undefined"
              @click="providersSettings?.openCreate()"
            >
              <Plus aria-hidden="true" />{{ t('添加供应商') }}
            </BButton>
          </div>
          <BButton v-else-if="section === 'projects' || (section === 'governance' && !projects.length)" size="sm" :disabled="!available" @click="emit('addProject')">
            <Plus aria-hidden="true" />{{ t('添加项目') }}
          </BButton>
        </div>
        <p v-if="error" class="inspection-error" role="alert">{{ error }}</p>
        <RuntimeStatusBanner inset :runtime="runtime" @reconnect="emit('reconnect')" @restart="emit('restartRuntime')" />

        <template v-if="section === 'general'">
          <section class="settings-group">
            <h2 class="settings-group-title">{{ t('对话与习惯') }}</h2>
            <div ref="languageCardWrap" class="settings-card-trip-wrap">
              <LanguageTripStage :trip="languageTrip" :theme="effectiveTheme" :max-height="languageTripMaxHeight" />
              <div class="settings-card">
                <div class="settings-row" data-setting-id="general-language">
                  <span>{{ t('语言') }}</span>
                  <BSelectButton
                    :model-value="i18n.preference.value"
                    :label="t('语言')"
                    :options="i18n.options.value"
                    :disabled="i18n.saving.value"
                    @update:model-value="handleLanguagePreferenceChange"
                  />
                </div>
              <div class="settings-row" data-setting-id="general-send-shortcut">
                <div class="settings-row-copy">
                  <span>{{ t('发送消息快捷键') }}</span>
                  <p class="muted">{{ workbenchPreferences.sendShortcut === 'enter' ? t('Enter 发送，Shift+Enter 换行') : t('{0} 发送，Enter 换行', { 0: isMac ? '⌘Enter' : 'Ctrl+Enter' }) }}</p>
                </div>
                <BSegmentedControl v-model="workbenchPreferences.sendShortcut" :label="t('发送消息快捷键')" :options="sendShortcutOptions" />
              </div>
              <div class="settings-row" data-setting-id="general-expand-process">
                <span>{{ t('默认展开思考与工具过程') }}</span>
                <BSwitch v-model="workbenchPreferences.expandProcessByDefault" :label="t('默认展开思考与工具过程')" />
              </div>
              <div class="settings-row" data-setting-id="general-keep-awake">
                <div class="settings-row-copy">
                  <span>{{ t('防休眠（Keep Awake）') }}</span>
                  <p class="muted">{{ t('防止长任务或批量 Agent 运行期间系统进入自动休眠') }}</p>
                </div>
                <BSegmentedControl v-model="workbenchPreferences.keepAwake" :label="t('防休眠')" :options="keepAwakeOptions" />
              </div>
              <div class="settings-row" data-setting-id="general-link-routing">
                <div class="settings-row-copy">
                  <span>{{ t('外部链接打开方式') }}</span>
                  <p class="muted">{{ t('控制文档或对话中外部链接默认打开位置') }}</p>
                </div>
                <BSegmentedControl v-model="workbenchPreferences.linkRouting" :label="t('外部链接打开方式')" :options="linkRoutingOptions" />
              </div>
              </div>
            </div>
          </section>

          <section class="settings-group">
            <h2 class="settings-group-title">{{ t('新会话与维护') }}</h2>
            <div class="settings-card">
              <div class="settings-row" data-setting-id="general-currency">
                <span>{{ t('费用换算货币') }}</span>
                <BSelectButton v-model="currency.preference.value" :label="t('费用换算货币')" :options="currency.options.value" :disabled="currency.saving.value" />
              </div>
              <div class="settings-row" data-setting-id="general-history-mode">
                <span>{{ t('新会话历史保存') }}</span>
                <BSelectButton v-model="historyMode" :label="t('新会话历史保存')" :options="[{ value: 'native', label: t('由 Agent 保存') }, { value: 'local', label: t('同时保留 Kona 运行记录') }]" />
              </div>
              <div class="settings-row" data-setting-id="general-isolated">
                <div class="settings-row-copy">
                  <span>{{ t('新会话使用独立工作副本') }}</span>
                  <p class="muted">{{ t('在独立 Git worktree 中运行，不直接改动主工作区') }}</p>
                </div>
                <BSwitch v-model="isolated" :label="t('新会话使用独立工作副本')" />
              </div>
              <div class="settings-row" data-setting-id="general-auto-archive">
                <div class="settings-row-copy">
                  <span>{{ t('空闲会话自动归档') }}</span>
                  <p class="muted">{{ t('定期将超过指定天数未活动且非运行中的会话自动归档') }}</p>
                </div>
                <BSelectButton
                  :model-value="String(platformSettingsState.autoArchiveDays ?? 0)"
                  :label="t('空闲会话自动归档')"
                  :disabled="!available || platformSettingsSaving"
                  :options="[
                    { value: '0', label: t('关闭') },
                    { value: '7', label: t('7 天后归档') },
                    { value: '14', label: t('14 天后归档') },
                    { value: '30', label: t('30 天后归档') },
                  ]"
                  @update:model-value="setAutoArchiveDays"
                />
              </div>
            </div>
          </section>
          <p v-if="i18n.error.value" role="alert" class="inspection-error">{{ i18n.error.value }}</p>
          <p v-if="currency.error.value" role="alert" class="inspection-error">{{ currency.error.value }}</p>
          <PlatformGovernanceSettings mode="general" :agents="agents" :available="available" />
        </template>

        <AppearanceSettings v-else-if="section === 'appearance'" v-model:theme="theme" v-model:preferences="appearance" :effective-theme="effectiveTheme" />

        <template v-else-if="section === 'notifications'">
          <section class="settings-group">
            <h2 class="settings-group-title">{{ t('桌面提醒与提示音') }}</h2>
            <div class="settings-card">
              <div class="settings-row" data-setting-id="general-notifications">
                <div class="settings-row-copy">
                  <span>{{ t('后台会话完成与确认提醒') }}</span>
                  <p class="muted">{{ t('非当前会话完成或等待权限时显示提醒') }}</p>
                </div>
                <BSwitch v-model="workbenchPreferences.desktopNotifications" :label="t('后台会话完成与确认提醒')" />
              </div>
              <div class="settings-row" data-setting-id="general-sound">
                <div class="settings-row-copy">
                  <span>{{ t('通知提示音效') }}</span>
                  <p class="muted">{{ t('会话完成、等待确认或发生错误时播放柔和提示音') }}</p>
                </div>
                <div class="settings-row-inline-controls">
                  <BButton size="sm" variant="ghost" @click="testNotificationSound"><Volume2 aria-hidden="true" />{{ t('试听') }}</BButton>
                  <BSwitch v-model="workbenchPreferences.soundEnabled" :label="t('通知提示音效')" />
                </div>
              </div>
              <div v-if="workbenchPreferences.soundEnabled" class="settings-row">
                <span>{{ t('仅窗口未聚焦时播放提示音') }}</span>
                <BSwitch v-model="workbenchPreferences.soundOnlyUnfocused" :label="t('仅窗口未聚焦时播放提示音')" />
              </div>
            </div>
          </section>
          <PlatformGovernanceSettings mode="notifications" :available="available" />
        </template>

        <KeyboardShortcuts v-else-if="section === 'shortcuts'" />

        <template v-else-if="section === 'workspace'">
          <section class="settings-group">
            <header class="settings-group-heading">
              <h2 class="settings-group-title">{{ t('布局') }}</h2>
              <BButton size="sm" variant="ghost" :disabled="layoutAtDefault" @click="resetLayout">
                <RotateCcw aria-hidden="true" />{{ t('恢复默认布局') }}
              </BButton>
            </header>
            <div class="settings-card">
              <div class="settings-row" data-setting-id="workspace-nav">
                <span>{{ t('展开会话导航') }}</span>
                <BSwitch :model-value="!navigationCollapsed" :label="t('展开会话导航')" @update:model-value="navigationCollapsed = !$event" />
              </div>
              <div class="settings-row" data-setting-id="workspace-open">
                <span>{{ t('展开桌面工作区') }}</span>
                <BSwitch v-model="workspaceOpen" :label="t('展开桌面工作区')" />
              </div>
              <div class="settings-row" data-setting-id="workspace-default-view">
                <span>{{ t('新会话默认工作区视图') }}</span>
                <BSelectButton v-model="workbenchPreferences.defaultWorkspaceView" :label="t('新会话默认工作区视图')" :options="defaultWorkspaceOptions" />
              </div>
              <div class="settings-row settings-row-slider" data-setting-id="workspace-split" :title="t('双击滑块恢复默认宽度')" @dblclick="resetSplit">
                <BSlider v-model="split" :label="t('对话栏宽度')" :min="30" :max="75" :step="1" :value-text="`${Math.round(split)}%`" />
              </div>
            </div>
          </section>

          <section class="settings-group">
            <h2 class="settings-group-title">{{ t('代码与差异') }}</h2>
            <div class="settings-card">
              <div class="settings-row" data-setting-id="workspace-code-wrap">
                <span>{{ t('代码默认自动换行') }}</span>
                <BSwitch v-model="workbenchPreferences.codeWrap" :label="t('代码默认自动换行')" />
              </div>
              <div class="settings-row" data-setting-id="workspace-code-line-numbers">
                <span>{{ t('代码编辑器显示行号') }}</span>
                <BSwitch v-model="workbenchPreferences.codeLineNumbers" :label="t('代码编辑器显示行号')" />
              </div>
              <div class="settings-row" data-setting-id="workspace-editor-autosave">
                <span>{{ t('编辑器自动保存') }}</span>
                <BSegmentedControl v-model="workbenchPreferences.editorAutoSave" :label="t('编辑器自动保存')" :options="editorAutoSaveOptions" />
              </div>
              <div class="settings-row" data-setting-id="workspace-editor-tab-size">
                <span>{{ t('代码缩进宽度') }}</span>
                <BSegmentedControl :model-value="String(workbenchPreferences.editorTabSize)" :label="t('代码缩进宽度')" :options="editorTabSizeOptions" @update:model-value="updateEditorTabSize" />
              </div>
              <div class="settings-row" data-setting-id="workspace-editor-newline">
                <span>{{ t('保存时自动补末尾换行') }}</span>
                <BSwitch v-model="workbenchPreferences.editorInsertFinalNewline" :label="t('保存时自动补末尾换行')" />
              </div>
              <div class="settings-row" data-setting-id="workspace-diff-mode">
                <span>{{ t('默认差异视图') }}</span>
                <BSegmentedControl v-model="workbenchPreferences.diffViewMode" :label="t('默认差异视图')" :options="diffViewOptions" />
              </div>
            </div>
          </section>
        </template>

        <template v-else-if="section === 'terminal'">
          <section class="settings-group">
            <h2 class="settings-group-title">{{ t('内置终端') }}</h2>
            <div class="settings-card">
              <div class="settings-row" data-setting-id="workspace-terminal-cursor">
                <span>{{ t('终端光标样式') }}</span>
                <BSegmentedControl v-model="workbenchPreferences.terminalCursorStyle" :label="t('终端光标样式')" :options="terminalCursorOptions" />
              </div>
              <div class="settings-row" data-setting-id="workspace-terminal-scrollback">
                <span>{{ t('终端回滚行数') }}</span>
                <BSegmentedControl :model-value="String(workbenchPreferences.terminalScrollback)" :label="t('终端回滚行数')" :options="terminalScrollbackOptions" @update:model-value="updateTerminalScrollback" />
              </div>
            </div>
          </section>
          <PlatformGovernanceSettings mode="terminal" :available="available" />
        </template>

        <AgentSettings v-else-if="section === 'agents'" :agents="agents" :available="available" :detected-count="detectedAgentCount" @changed="emit('agentChanged')" @workbuddy="emit('workbuddy')" @doubao="emit('doubao')" @open-providers="section = 'providers'" @reorder-agents="emit('reorderAgents', $event)" />

        <ModelProvidersSettings v-else-if="section === 'providers'" ref="providersSettings" :agents="agents" :available="available" @changed="emit('agentChanged')" />

        <PlatformGovernanceSettings v-else-if="section === 'security'" mode="security" standalone :agents="agents" :available="available" />

        <template v-else-if="section === 'projects'">
          <div v-if="projects.length" class="settings-card">
            <div v-for="project in projects" :key="project.id" class="settings-row settings-project">
              <div><strong>{{ project.name }}</strong><span>{{ project.path }}</span></div>
              <div class="settings-project-row-actions">
                <BButton variant="ghost" size="sm" :disabled="!available" @click="emit('native', project.id)">{{ t('原生会话') }}</BButton>
                <BButton variant="ghost" size="sm" class="settings-project-remove" :disabled="!available" @click="emit('removeProject', project.id)">{{ t('移除') }}</BButton>
              </div>
            </div>
          </div>
          <p v-else class="muted">{{ t('尚未添加项目。') }}</p>
          <PlatformGovernanceSettings v-if="projects.length" mode="projects" :projects="projects" :agents="agents" :available="available" />
        </template>

        <template v-else-if="section === 'governance'">
          <PlatformGovernanceSettings v-if="projects.length" mode="governance" standalone :projects="projects" :agents="agents" :available="available" />
          <p v-else class="muted">{{ t('尚未添加项目，添加后可配置质量门禁与定时巡检。') }}</p>
        </template>

        <template v-else-if="section === 'usage'">
          <UsagePricingSettings :available="available" />
          <PlatformGovernanceSettings mode="budget" :available="available" />
        </template>

        <PlatformGovernanceSettings v-else-if="section === 'network'" mode="network" standalone :available="available" />

        <template v-else-if="section === 'about'">
          <section class="settings-card settings-about-hero" :aria-label="t('应用信息')">
            <BrandMark class="settings-about-logo" />
            <h2 class="settings-about-name">Kona</h2>
            <span class="settings-about-version">v{{ version }}</span>
          </section>

          <AppUpdateSection />

          <section class="settings-group">
            <h2 class="settings-group-title">{{ t('运行环境') }}</h2>
            <div class="settings-card">
              <div class="settings-row">
                <div class="settings-row-copy">
                  <span>{{ t('后台连接') }}</span>
                  <p v-if="runtime.detail" class="muted">{{ runtime.detail }}</p>
                </div>
                <div class="settings-about-runtime">
                  <span class="settings-about-status" :data-state="runtime.state" role="status">{{ runtimeLabel }}</span>
                  <BButton size="sm" variant="ghost" :disabled="runtime.state === 'updating' || runtime.state === 'update-pending' && !runtime.canRestart" @click="emit('reconnect')">{{ t('重新连接') }}</BButton>
                  <BButton v-if="runtime.canForceRestart && !runtime.canRestart && runtime.state !== 'updating'" size="sm" variant="primary" @click="emit('restartRuntime')">{{ t('立即切换后台') }}</BButton>
                </div>
              </div>
              <div class="settings-row" data-setting-id="about-git">
                <div class="settings-row-copy">
                  <span>Git</span>
                  <p class="muted" :class="{ 'settings-about-git-path': gitEnv?.installed }">
                    {{ gitEnv?.installed ? (gitEnv.path || t('已就绪')) : gitEnvLoading ? t('正在检测…') : t('未检测到 Git，安装后可使用代码差异、提交与独立副本') }}
                  </p>
                </div>
                <div class="settings-about-runtime">
                  <span class="settings-about-badge" :data-state="gitEnv?.installed ? 'installed' : gitEnvLoading ? 'loading' : 'missing'" role="status">
                    {{ gitEnv?.installed ? t('已安装{0}', { 0: gitEnv.version ? ` ${gitEnv.version}` : '' }) : gitEnvLoading ? t('检测中') : t('未安装') }}
                  </span>
                  <template v-if="!gitEnvLoading && gitEnv && !gitEnv.installed">
                    <BButton v-if="gitEnv.canInstallClt" size="sm" variant="primary" :loading="installingGitClt" @click="installGitClt">
                      {{ installingGitClt ? t('正在唤起…') : t('安装命令行工具') }}
                    </BButton>
                    <BButton size="sm" :variant="gitEnv.canInstallClt ? 'ghost' : 'primary'" @click="openGitDownload">{{ t('下载 Git') }}</BButton>
                  </template>
                  <BButton size="sm" variant="ghost" :loading="gitEnvLoading" @click="loadGitEnv(true)">{{ gitEnvLoading ? t('检测中…') : t('重新检测') }}</BButton>
                </div>
              </div>
            </div>
          </section>

          <section class="settings-group" data-setting-id="about-data-backup">
            <h2 class="settings-group-title">{{ t('数据与配置迁移') }}</h2>
            <div class="settings-card">
              <div class="settings-row">
                <div class="settings-row-copy">
                  <span>{{ t('本地数据目录') }}</span>
                  <p class="muted">{{ t('在系统文件管理器中打开 Kona 数据库、日志与配置文件所在目录') }}</p>
                </div>
                <BButton size="sm" variant="ghost" @click="openLocalDataDirectory"><FolderOpen aria-hidden="true" />{{ t('打开目录') }}</BButton>
              </div>
              <div class="settings-row">
                <div class="settings-row-copy">
                  <span>{{ t('全量配置备份（脱敏 JSON）') }}</span>
                  <p class="muted">{{ t('导出或恢复主题、工作台偏好、审批策略与治理规则（自动剔除 Webhook 地址）') }}</p>
                </div>
                <div class="settings-row-inline-controls">
                  <input ref="backupInput" type="file" accept="application/json,.json" hidden @change="importSettingsBackup">
                  <BButton size="sm" variant="ghost" @click="exportSettingsBackup"><Download aria-hidden="true" />{{ t('导出备份') }}</BButton>
                  <BButton size="sm" variant="ghost" @click="backupInput?.click()"><Upload aria-hidden="true" />{{ t('导入备份') }}</BButton>
                </div>
              </div>
            </div>
          </section>
        </template>
      </div>
      </BScrollArea>
    </div>
  </section>
</template>
