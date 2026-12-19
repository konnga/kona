<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import type { WorkspaceContext } from '../../../shared/workspace'
import ActionButton from './ActionButton.vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue'
import {
  BButton,
  BCheckbox,
  BMenu,
  BScrollArea,
  BSearchField,
  BSelectButton,
  BSheet,
  BSpinner,
  BSwitch,
} from '@buddy-ui/vue'
import {
  Blocks, ChevronDown, ChevronLeft, ChevronRight, Download, Ellipsis, FileText, Filter, Folder, History,
  Layers, LayoutGrid, ListTree, PanelRightClose, PanelRightOpen, Plus, RefreshCw, Server, X,
} from '@lucide/vue'
import type { AgentId, AgentInfo, Project, Session } from '../../../shared/protocol'
import type { CapabilityMcp, CapabilitySkill, SkillGroup } from '../../../shared/agent-capabilities'
import type { CapabilityBatchAction } from '../../../shared/capability-management'
import type { McpMarketCandidate, SkillMarketBundle } from '../../../shared/capability-market'
import {
  configurationChanged,
  destinationOptions,
  inventoryGroups,
  scopeLabel,
  type CapabilityKind,
  type Installation,
  type Inventory,
  type ResourceGroup,
} from '../capability-inventory'
import AgentIcon from './AgentIcon.vue'
import EmptyStateIllustration from './EmptyStateIllustration.vue'
import CapabilitySidebar from './CapabilitySidebar.vue'
import CapabilitySkillTree from './CapabilitySkillTree.vue'
import { useCapabilityLibrary } from '../use-capability-library'
import CapabilityManagerPanel from './CapabilityManagerPanel.vue'
import McpConfigurationPanel from './McpConfigurationPanel.vue'
import CapabilityDiscovery from './CapabilityDiscovery.vue'
import CapabilityMarketInstallSheet from './CapabilityMarketInstallSheet.vue'
import CapabilityResourceDetail from './CapabilityResourceDetail.vue'
import CapabilitySources from './CapabilitySources.vue'
import CapabilityRuntime from './CapabilityRuntime.vue'
import CapabilityBatchPanel from './CapabilityBatchPanel.vue'
import CapabilitySkillGroups from './CapabilitySkillGroups.vue'
import CapabilityInstructionsPanel from './CapabilityInstructionsPanel.vue'

const props = defineProps<{
  open: boolean
  kind: CapabilityKind
  session: Session | null
  sessions: WorkspaceContext[]
  agents: AgentInfo[]
  projects: Project[]
}>()
const emit = defineEmits<{ resource: [kind: 'skills' | 'mcp', page: 'installed' | 'groups' | 'instructions'] }>()
const { agents, catalog, busy, complete, issues, groupCount, instructionCount, load, cancel } = useCapabilityLibrary(props)
const agent = ref<AgentId | 'all'>(props.session?.agentId ?? 'all')
const scope = ref('all'),
  view = ref('installed'),
  query = ref('')
const filterOpen = ref(false),
  originFilter = ref('all'),
  statusFilter = ref('all'),
  driftOnly = ref(false),
  layout = ref<'tree' | 'grid'>('tree')
try {
  if (props.kind === 'skill') {
    const saved = localStorage.getItem('kona.capabilities.skill-layout')
    if (saved === 'grid') layout.value = 'grid'
  }
} catch {}
watch(layout, (value) => {
  if (props.kind === 'skill')
    try {
      localStorage.setItem('kona.capabilities.skill-layout', value)
    } catch {}
})
const selectedGroup = ref(''),
  selecting = ref(false),
  checkedKeys = ref<string[]>([])
const presetMembers = ref<string[]>([]),
  preset = ref<SkillGroup | null>(null)
const workbench = ref<HTMLElement>()
const content = ref<HTMLElement>()
const workbenchWidth = ref(0)
const compact = ref(false)
const wideContent = ref(false)
const sidebarId = useId()
const SIDEBAR_DEFAULT_WIDTH = 200
const SIDEBAR_MIN_WIDTH = 148
const SIDEBAR_MAX_WIDTH = 360
const sidebarWidth = ref(SIDEBAR_DEFAULT_WIDTH)
try {
  const savedWidth = Number(localStorage.getItem('kona.capabilities.sidebar-width'))
  if (Number.isFinite(savedWidth) && savedWidth >= SIDEBAR_MIN_WIDTH && savedWidth <= SIDEBAR_MAX_WIDTH) {
    sidebarWidth.value = Math.round(savedWidth)
  }
} catch {}
watch(sidebarWidth, (value) => {
  try { localStorage.setItem('kona.capabilities.sidebar-width', String(value)) } catch {}
})
const sidebarMaxWidth = computed(() =>
  workbenchWidth.value > 0
    ? Math.max(SIDEBAR_MIN_WIDTH + 20, Math.min(SIDEBAR_MAX_WIDTH, Math.floor(workbenchWidth.value * 0.45)))
    : SIDEBAR_MAX_WIDTH,
)
const clampedSidebarWidth = computed(() =>
  Math.max(SIDEBAR_MIN_WIDTH, Math.min(sidebarMaxWidth.value, sidebarWidth.value)),
)
const collapsedOverride = ref<boolean | null>(null)
const sidebarCollapsed = computed(() => collapsedOverride.value ?? compact.value)
const splitMcp = computed(() => props.kind === 'mcp' && wideContent.value && !selecting.value)
let resize: ResizeObserver | undefined
onMounted(() => {
  resize = new ResizeObserver((entries) => {
    for (const { target, contentRect } of entries) {
      // Hidden workspace tabs report zero width. Keep their layout until they become visible again.
      if (!contentRect.width) continue
      if (target === workbench.value) {
        workbenchWidth.value = contentRect.width
        compact.value = contentRect.width < 480
      }
      if (target === content.value) wideContent.value = contentRect.width >= 600
    }
  })
  resize.observe(workbench.value!)
  resize.observe(content.value!)
})
watch(compact, () => { collapsedOverride.value = null })
onBeforeUnmount(() => resize?.disconnect())
const selectedProject = computed(() => props.projects.find((p) => scope.value === 'project:' + p.id))
const inventories = computed(() => catalog.value.filter(({ context }) => {
  if (agent.value !== 'all' && context.agentId !== agent.value) return false
  if (scope.value === 'all') return true
  if (scope.value === 'current') return context.id === props.session?.id
  return context.id.startsWith('capability:project:') && context.projectId === selectedProject.value?.id
}))
const librarySkills = computed(() => inventoryGroups(catalog.value, 'skill'))
const libraryMcp = computed(() => inventoryGroups(catalog.value, 'mcp'))
const libraryRows = computed(() => props.kind === 'skill' ? librarySkills.value : libraryMcp.value)
const groups = computed(() => {
  const all = new Map(libraryRows.value.map((row) => [row.name, row]))
  return inventoryGroups(inventories.value, props.kind).map((row) => ({
    ...row, drift: all.get(row.name)?.drift ?? row.drift, stateDrift: all.get(row.name)?.stateDrift ?? row.stateDrift,
  }))
})
function agentCounts(rows: ResourceGroup[]) {
  const counts = new Map<string, number>()
  for (const row of rows)
    for (const id of new Set(row.installs.map((i) => i.inventory.context.agentId))) counts.set(id, (counts.get(id) ?? 0) + 1)
  return counts
}
function count(n: number) { return complete.value || n > 0 ? n : undefined }
const agentOptions = computed(() => {
  const counts = agentCounts(libraryRows.value)
  return agents.value.map((a) => ({ value: a.id, label: a.name, count: count(counts.get(a.id) ?? 0) }))
})
const projectOptions = computed(() => props.projects.map((p) => {
  const rows = inventoryGroups(catalog.value.filter((i) => i.context.projectId === p.id && i.context.id.startsWith('capability:project:')), props.kind)
  const counts = agentCounts(rows)
  return { value: 'project:' + p.id, label: p.name, path: p.path, count: count(rows.length),
    agents: agents.value.filter((a) => counts.has(a.id)).map((a) => ({ value: a.id, label: a.name, count: counts.get(a.id) })) }
}))
const contextLabel = computed(() => {
  const project = selectedProject.value?.name ?? (scope.value === 'current' ? t('当前会话') : '')
  const platform = agentOptions.value.find((item) => item.value === agent.value)?.label
  return [project, platform].filter(Boolean).join(' · ')
})
function browse(nextAgent: AgentId | 'all', nextScope: string) {
  agent.value = nextAgent
  scope.value = nextScope
  selectedGroup.value = ''
  view.value = 'installed'
  clearFilters()
  resetSelection()
}
function setAgent(value: string) {
  const entry = agents.value.find((a) => a.id === value)
  if (entry) browse(scope.value === 'all' && agent.value === value && view.value === 'installed' ? 'all' : entry.id, 'all')
}
function setScope(value: string, id?: string) {
  const platform = value === 'current' ? props.session?.agentId : agents.value.find((a) => a.id === id)?.id
  browse(platform ?? 'all', value)
}
const targets = computed(() => {
  const found = new Set<string>()
  return destinationOptions(inventories.value.filter((i) => !i.context.archived), props.kind).filter((d) => {
    const key = d.inventory.context.agentId + ':' + d.target.id
    if (found.has(key)) return false
    found.add(key)
    return true
  })
})
const canInstall = computed(() => !busy.value && targets.value.length > 0)
const nativeSession = computed(() =>
  (scope.value === 'current' || scope.value === 'all') && props.session?.agentId === 'codex' &&
    (agent.value === 'all' || agent.value === props.session.agentId) ? props.session : null,
)
const views = computed(() => [
  { value: 'skills', label: 'Skills', icon: Blocks, count: count(librarySkills.value.length) },
  { value: 'groups', label: t('技能包'), icon: Layers, count: groupCount.value ?? undefined },
  { value: 'mcp', label: 'MCP Servers', icon: Server, count: count(libraryMcp.value.length) },
  { value: 'instructions', label: t('AI 指令'), icon: FileText, count: instructionCount.value ?? undefined },
])
const resourcePage = computed(() => props.kind === 'skill' ? 'skills' : 'mcp')
const sidebarPage = computed(() => view.value === 'groups' ? 'groups'
  : view.value === 'instructions' ? 'instructions'
    : view.value === 'installed' && (agent.value !== 'all' || scope.value !== 'all') ? '' : resourcePage.value)
const visited = ref(new Set([view.value]))
watch(view, (value) => visited.value.add(value))
function showPage(page: 'installed' | 'groups' | 'instructions') {
  if (page === 'installed') browse('all', 'all')
  else view.value = page
}
function navigate(value: string) {
  if (value === 'instructions') {
    view.value = 'instructions'
    return
  }
  const kind = value === 'mcp' ? 'mcp' : 'skills'
  const page = value === 'groups' ? 'groups' : 'installed'
  if (kind !== resourcePage.value) emit('resource', kind, page)
  else showPage(page)
}
defineExpose({ showPage })
const sourceOptions = computed(() => [
  { value: 'all', label: t('全部来源') },
  { value: 'writable', label: t('可管理') },
  { value: 'readonly', label: t('只读') },
  ...[...new Set(groups.value.flatMap((g) => g.installs.map((i) => i.item.origin)))].map((value) => ({
    value,
    label: value === 'user' ? t('全局') : scopeLabel(value),
  })),
])
const contextKey = computed(() =>
  [
    agent.value,
    scope.value,
    props.session?.id,
    props.session?.cwd,
    agents.value.map((a) => a.id).join(','),
  ].join('|'),
)
function resetSelection() {
  selecting.value = false
  checkedKeys.value = []
}
watch(inventories, () => {
  if (busy.value) return
  const valid = new Set(groups.value.flatMap((g) => g.installs.map((i) => i.key)))
  checkedKeys.value = checkedKeys.value.filter((id) => valid.has(id))
})
watch(agents, (list) => {
  if (agent.value !== 'all' && !list.some((item) => item.id === agent.value)) {
    agent.value = 'all'
  }
})
watch(nativeSession, (session) => {
  if (!session && view.value === 'runtime') view.value = 'installed'
})

function visibleInstallation(i: Installation) {
  const item = i.item
  return (
    (originFilter.value === 'all' ||
      originFilter.value === item.origin ||
      (originFilter.value === 'writable' && !!item.targetId) ||
      (originFilter.value === 'readonly' && !item.targetId)) &&
    (statusFilter.value !== 'enabled' || item.enabled !== false) &&
    (statusFilter.value !== 'disabled' || item.enabled === false)
  )
}
const visible = computed(() => {
  const q = query.value.trim().toLocaleLowerCase(),
    allowed = preset.value ? new Set(preset.value.skills) : null
  return groups.value
    .filter(
      (g) => (!allowed || allowed.has(g.name)) && (!driftOnly.value || g.drift || g.stateDrift),
    )
    .map((g) => ({
      ...g,
      installs: g.installs.filter(
        (i) =>
          visibleInstallation(i) &&
          [
            i.item.name,
            i.item.path,
            i.inventory.agentName,
            'description' in i.item ? i.item.description : [i.item.url, i.item.command, i.item.referenceNames.join(' ')].filter(Boolean).join(' '),
          ].some((text) => text.toLocaleLowerCase().includes(q)),
      ),
    }))
    .filter((g) => g.installs.length)
    .sort((a, b) => a.name.localeCompare(b.name))
})
const group = computed(() => {
  const selected = visible.value.find((g) => g.name === selectedGroup.value)
  const row = selected ?? (splitMcp.value ? visible.value[0] : undefined)
  return row && groups.value.find((g) => g.name === row.name)
})
const showList = computed(() => !group.value || splitMcp.value)
const titles: Record<string, string> = liveI18n(() => ({ groups: t('技能包'), instructions: t('AI 指令'), market: t('发现'), sources: t('扫描来源'), runtime: t('运行时') }))
const missingMembers = computed(
  () => preset.value?.skills.filter((name) => !groups.value.some((g) => g.name === name)) ?? [],
)
const checked = computed(() =>
  groups.value.flatMap((g) => g.installs).filter((i) => checkedKeys.value.includes(i.key)),
)
const visibleKeys = computed(() => [...new Set(visible.value.flatMap((g) => g.installs.map((i) => i.key)))])
const visibleCheckedCount = computed(() => {
  const set = new Set(checkedKeys.value)
  return visibleKeys.value.filter((k) => set.has(k)).length
})
const allVisibleState = computed<boolean | 'indeterminate'>(() => {
  if (!visibleKeys.value.length || !visibleCheckedCount.value) return false
  return visibleCheckedCount.value === visibleKeys.value.length ? true : 'indeterminate'
})
function groupCheckedState(g: ResourceGroup): boolean | 'indeterminate' {
  if (!g.installs.length) return false
  const set = new Set(checkedKeys.value)
  const n = g.installs.filter((i) => set.has(i.key)).length
  return n === g.installs.length ? true : n ? 'indeterminate' : false
}
const filtered = computed(
  () =>
    !!(query.value.trim() || preset.value || driftOnly.value || originFilter.value !== 'all' || statusFilter.value !== 'all'),
)
function clearFilters() {
  query.value = ''
  originFilter.value = 'all'
  statusFilter.value = 'all'
  preset.value = null
  driftOnly.value = false
}
function toggle(key: string, on: boolean) {
  checkedKeys.value = on
    ? [...new Set([...checkedKeys.value, key])]
    : checkedKeys.value.filter((k) => k !== key)
}
function toggleSelectAll(on: boolean) {
  const next = new Set(checkedKeys.value)
  for (const key of visibleKeys.value) {
    if (on) next.add(key)
    else next.delete(key)
  }
  checkedKeys.value = [...next]
}
function clearChecked() {
  checkedKeys.value = []
}
function openGroups(names: string[]) {
  presetMembers.value = names
  view.value = 'groups'
}
function useGroup(value: SkillGroup) {
  preset.value = value
  view.value = 'installed'
  selectedGroup.value = ''
  resetSelection()
}

interface Editor {
  inventory: Inventory
  role: 'skill' | 'mcp' | 'recovery'
  importing?: boolean
  item: CapabilitySkill | CapabilityMcp | null
  skill: SkillMarketBundle | null
  mcp: McpMarketCandidate | null
  targetId?: string
}
const editor = shallowRef<Editor | null>(null),
  choose = shallowRef<{
    role: 'create' | 'import' | 'recovery'
    skill: SkillMarketBundle | null
    mcp: McpMarketCandidate | null
  } | null>(null)
const legacy = shallowRef<{ inventory: Inventory; session: Session; item: CapabilityMcp | null } | null>(null)
const batch = shallowRef<{ action: CapabilityBatchAction; sources: Installation[] } | null>(null)
const marketInstall = shallowRef<{ skill: SkillMarketBundle | null; mcp: McpMarketCandidate | null } | null>(null)
watch([contextKey, () => props.open], ([key, open], [previous]) => {
  if (key === previous && open) return
  editor.value = null
  choose.value = null
  legacy.value = null
  batch.value = null
  marketInstall.value = null
})
function showRecovery(inventory: Inventory) {
  batch.value = null
  editor.value = { inventory, role: 'recovery', item: null, skill: null, mcp: null }
}
function requestEditor(
  role: 'create' | 'import' | 'recovery',
  skill: SkillMarketBundle | null = null,
  mcp: McpMarketCandidate | null = null,
) {
  choose.value = { role, skill, mcp }
  const eligible =
    role === 'recovery'
      ? inventories.value
      : inventories.value.filter(
          (i) => !i.context.archived && i.report.targets.some((t) => t.kind === props.kind),
        )
  const current = scope.value === 'all' && props.session?.agentId === agent.value
    ? eligible.find((i) => i.context.id === props.session?.id) : undefined
  if (current || eligible.length === 1) finishChoose(current ?? eligible[0]!)
}
function finishChoose(inventory: Inventory, targetId?: string) {
  if (!choose.value) return
  editor.value = {
    inventory,
    role: choose.value.role === 'recovery' ? 'recovery' : props.kind,
    importing: choose.value.role === 'import',
    item: null,
    skill: choose.value.skill,
    mcp: choose.value.mcp,
    ...(targetId ? { targetId } : {}),
  }
  choose.value = null
}
function edit(inst: Installation) {
  editor.value = { inventory: inst.inventory, role: props.kind, item: inst.item, skill: null, mcp: null }
}
function openLegacy(inst?: Installation) {
  const session = nativeSession.value,
    inventory = inst?.inventory ?? inventories.value.find((i) => i.context.id === session?.id)
  if (session && inventory) legacy.value = { inventory, session, item: (inst?.item as CapabilityMcp) ?? null }
}
function startBatch(action: CapabilityBatchAction, items: Installation[]) {
  if (!items.length || busy.value) return
  batch.value = { action, sources: [...items] }
}
function batchItems() {
  const canManage = checked.value.every((i) => i.item.targetId && !i.inventory.context.archived)
  const canToggle =
    canManage &&
    checked.value.every((i) => i.inventory.report.targets.find((t) => t.id === i.item.targetId)?.toggle)
  const unique = new Set(checked.value.map((i) => i.item.name)).size === checked.value.length
  return [
    { id: 'copy', label: t('安装到其他位置…'), disabled: !unique },
    { id: 'sync', label: t('同步已有安装…'), disabled: !unique },
    { id: 'enable', label: t('启用…'), disabled: !canToggle },
    { id: 'disable', label: t('停用…'), disabled: !canToggle },
    { id: 'remove', label: t('移除…'), danger: true, disabled: !canManage },
    ...(props.kind === 'skill' ? [{ id: 'group', label: t('保存为技能包…'), separatorBefore: true }] : []),
  ]
}
function batchMenu(id: string) {
  if (id === 'group') openGroups([...new Set(checked.value.map((i) => i.item.name))])
  else startBatch(id as CapabilityBatchAction, checked.value)
}
const menu = computed(() => [
  ...(props.kind === 'skill' && view.value === 'installed' && showList.value
    ? [{ id: 'import', label: t('导入 Skill'), disabled: !canInstall.value }] : []),
  { id: 'market', label: t('发现') },
  { id: 'sources', label: t('扫描来源') },
  ...(nativeSession.value ? [{ id: 'runtime', label: t('运行时') }] : []),
  { id: 'drift-only', label: t('仅看漂移'), checked: driftOnly.value, separatorBefore: true },
  { id: 'status', label: t('配置状态'), children: statusOptions.map((option) => ({ id: 'status:' + option.value, label: option.label })) },
  { id: 'history', label: t('恢复记录'), disabled: !inventories.value.length },
  ...(nativeSession.value && props.kind === 'mcp' ? [{ id: 'legacy', label: t('恢复副本') }] : []),
])
function more(id: string) {
  if (id === 'import') requestEditor('import')
  else if (id === 'history') requestEditor('recovery')
  else if (id === 'legacy') openLegacy()
  else if (id === 'market' || id === 'sources' || id === 'runtime') view.value = id
  else if (id.startsWith('status:')) {
    view.value = 'installed'
    selectedGroup.value = ''
    statusFilter.value = id.slice(7)
  }
}
function onMenuCheck(id: string, value: boolean) {
  if (id === 'drift-only') {
    view.value = 'installed'
    selectedGroup.value = ''
    driftOnly.value = value
  }
}
const statusOptions = liveI18n(() => ([
  { value: 'all', label: t('全部状态') },
  { value: 'enabled', label: t('已启用') },
  { value: 'disabled', label: t('已停用') },
]))
function selectBatch(value: boolean) {
  resetSelection()
  selecting.value = value
}
function checkRow(installs: Installation[], value: boolean) {
  const next = new Set(checkedKeys.value)
  for (const i of installs) { if (value) next.add(i.key); else next.delete(i.key) }
  checkedKeys.value = [...next]
}
let detailNode = ''
const detailBack = ref<InstanceType<typeof ActionButton>>()
const discoveryRef = ref<InstanceType<typeof CapabilityDiscovery>>()
const skillGroupsRef = ref<InstanceType<typeof CapabilitySkillGroups>>()
const instructionsRef = ref<InstanceType<typeof CapabilityInstructionsPanel>>()
const installedNames = computed(() => new Set(libraryRows.value.map((row) => row.name)))
const groupImportMenu = liveI18n(() => ([
  { id: 'sync-skillbuddy', label: t('从本机 SkillBuddy 同步') },
  { id: 'import-json', label: t('导入技能包 JSON…') },
]))
function onGroupImportMenu(id: string) {
  if (id === 'sync-skillbuddy') void skillGroupsRef.value?.syncSkillBuddy()
  else if (id === 'import-json') skillGroupsRef.value?.importJson()
}
function selectGroup(name: string, nodeId = '') {
  detailNode = nodeId
  selectedGroup.value = name
  if (!splitMcp.value) void nextTick(() => detailBack.value?.focus())
}
function clearGroup() {
  const name = selectedGroup.value
  selectedGroup.value = ''
  void nextTick(() => {
    const row = detailNode ? content.value?.querySelector<HTMLButtonElement>(`[data-node="${CSS.escape(detailNode)}"]`)?.closest<HTMLElement>('[role="treeitem"]') : content.value?.querySelector<HTMLButtonElement>(`.cap-resource-link[data-name="${CSS.escape(name)}"]`)
    row?.focus()
  })
}
const changed = () => configurationChanged()
</script>
<template>
  <section ref="workbench" class="cap-workbench" :aria-label="kind === 'skill' ? t('Skills 管理') : t('MCP 管理')">
    <section ref="content" class="cap-content" :aria-label="kind === 'skill' ? t('Skills 内容') : t('MCP 内容')">
      <header class="cap-head" :data-inventory="view === 'installed' && showList || undefined" :data-filters-open="filterOpen || undefined">
        <template v-if="view === 'installed' && showList">
          <div class="cap-search">
            <BSearchField v-model="query" hidden-label :label="t('筛选配置')" :placeholder="kind === 'skill' ? t('搜索 skills') : t('搜索 MCP 服务')" />
          </div>
          <ActionButton class="cap-compact-filters" size="sm" icon-only variant="ghost" :label="t('筛选配置')"
            :aria-expanded="filterOpen" @click="filterOpen = !filterOpen"><Filter aria-hidden="true" /></ActionButton>
          <div class="cap-list-controls">
            <BSelectButton v-model="originFilter" :label="t('配置来源')" :options="sourceOptions" />
            <div v-if="kind === 'skill'" class="cap-view-mode" role="group" :aria-label="t('清单布局')">
              <ActionButton variant="ghost" size="sm" icon-only :label="t('平铺')" :aria-pressed="layout === 'grid'" @click="layout = 'grid'"><LayoutGrid aria-hidden="true" /></ActionButton>
              <ActionButton variant="ghost" size="sm" icon-only :label="t('树形列表')" :aria-pressed="layout === 'tree'" @click="layout = 'tree'"><ListTree aria-hidden="true" /></ActionButton>
            </div>
            <label class="cap-batch-mode"><span>{{ t('批量管理') }}</span><BSwitch :label="t('批量管理')" :model-value="selecting" @update:model-value="selectBatch" /></label>
          </div>
        </template>
        <div v-else-if="view === 'installed' && group" class="cap-page-heading">
          <ActionButton ref="detailBack" variant="ghost" size="sm" icon-only :label="t('返回清单')" @click="clearGroup">
            <ChevronLeft aria-hidden="true" />
          </ActionButton>
          <h2 :title="group.name">{{ group.name }}</h2>
        </div>
        <div v-else class="cap-page-heading">
          <ActionButton v-if="view !== 'groups' && view !== 'instructions'" variant="ghost" size="sm" icon-only :label="t('返回清单')" @click="view = 'installed'"><ChevronLeft aria-hidden="true" /></ActionButton>
          <h2>{{ titles[view] }}</h2>
        </div>
        <div class="cap-head-actions">
          <ActionButton v-if="kind === 'mcp' && view === 'installed' && showList" size="sm" icon-only variant="ghost" :label="t('新增 MCP')" :disabled="!canInstall"
            @click="requestEditor('create')"><Plus aria-hidden="true" /></ActionButton>
          <template v-if="view === 'groups'">
            <ActionButton size="sm" icon-only variant="ghost" :label="t('新建技能包')"
              @click="skillGroupsRef?.create()"><Plus aria-hidden="true" /></ActionButton>
            <BMenu :items="groupImportMenu" @select="onGroupImportMenu">
              <ActionButton size="sm" icon-only variant="ghost" :label="t('导入技能包')"><Download aria-hidden="true" /></ActionButton>
            </BMenu>
          </template>
          <ActionButton v-if="view === 'instructions'" size="sm" icon-only variant="ghost" :label="t('新建 AI 指令')"
            @click="instructionsRef?.openCreate()"><Plus aria-hidden="true" /></ActionButton>
          <ActionButton
            size="sm"
            icon-only
            variant="ghost"
            :label="view !== 'instructions' && view !== 'groups' && view !== 'market' && busy ? t('取消扫描') : t('刷新')"
            @click="view === 'instructions' ? instructionsRef?.reload() : view === 'groups' ? skillGroupsRef?.reload() : view === 'market' ? discoveryRef?.reload() : busy ? cancel() : load()"
          >
            <X v-if="view !== 'instructions' && view !== 'groups' && view !== 'market' && busy" aria-hidden="true" /><RefreshCw v-else aria-hidden="true" />
          </ActionButton>
          <BMenu v-if="view !== 'instructions'" :items="menu" @select="more" @check="onMenuCheck">
            <ActionButton size="sm" icon-only variant="ghost" :label="t('管理菜单')"><Ellipsis aria-hidden="true" /></ActionButton>
          </BMenu>
          <ActionButton size="sm" icon-only variant="ghost" :label="sidebarCollapsed ? t('展开管理侧栏') : t('收起管理侧栏')"
            :aria-controls="sidebarId" :aria-expanded="!sidebarCollapsed" @click="collapsedOverride = !sidebarCollapsed">
            <PanelRightOpen v-if="sidebarCollapsed" aria-hidden="true" /><PanelRightClose v-else aria-hidden="true" />
          </ActionButton>
        </div>
      </header>
      <div v-if="sidebarCollapsed && contextLabel && view !== 'groups' && view !== 'instructions'" class="cap-current-context">
        <BButton size="sm" variant="ghost" :title="t('选择 Agent 和范围')" @click="collapsedOverride = false">
          {{ contextLabel }}
        </BButton>
      </div>
      <div v-show="view === 'installed'" class="cap-installed">
        <BScrollArea v-if="busy || issues.length || inventories.some((i) => i.report.truncated)" class="cap-notices" :label="t('扫描状态')">
          <div v-if="busy" class="cap-progress" role="status">
            <BSpinner size="sm" :label="t('扫描配置')" />{{ t('正在扫描配置') }}
          </div>
          <p v-for="issue in issues" :key="issue" role="alert" class="capability-error">{{ issue }}</p>
          <p v-if="inventories.some((i) => i.report.truncated)" class="cap-meta" role="status">
            {{ t('扫描达到上限，清单可能不完整。') }}
          </p>
        </BScrollArea>
        <div class="cap-inventory-body" :data-split="(splitMcp && !!group) || undefined">
          <BScrollArea v-show="showList" class="cap-scroll" :label="t('已安装清单')">
            <div class="cap-stack">
              <div v-if="preset" class="cap-actions">
                <strong><Folder aria-hidden="true" /> {{ preset.name }}</strong
                ><BButton variant="ghost" size="sm" @click="preset = null">{{ t('全部 Skills') }}</BButton>
              </div>
              <p v-if="missingMembers.length" class="cap-meta">
                {{ t('此范围尚未安装：') }}{{ missingMembers.join('、') }}
              </p>
              <div v-if="selecting" class="cap-selection" role="region" :aria-label="t('批量管理')" :data-has-selection="checked.length > 0 || undefined">
                <div class="cap-selection-left">
                  <span class="cap-selection-all">
                    <BCheckbox
                      size="sm"
                      :label="t('全选')"
                      :disabled="!visibleKeys.length"
                      :model-value="allVisibleState"
                      @update:model-value="toggleSelectAll"
                    />
                  </span>
                  <span class="cap-selection-count" role="status">{{ t('已选 {0} / {1}', { 0: checked.length, 1: visibleKeys.length }) }}</span>
                  <BButton v-if="checked.length" size="sm" variant="ghost" @click="clearChecked">{{ t('清空') }}</BButton>
                </div>
                <div class="cap-selection-right">
                  <BMenu :items="batchItems()" @select="batchMenu">
                    <BButton size="sm" :variant="checked.length ? 'primary' : 'secondary'" :disabled="!checked.length || busy">
                      {{ t('操作') }}<ChevronDown aria-hidden="true" />
                    </BButton>
                  </BMenu>
                  <BButton size="sm" variant="ghost" @click="resetSelection">{{ t('完成') }}</BButton>
                </div>
              </div>
              <CapabilitySkillTree v-if="kind === 'skill' && layout === 'tree' && visible.length"
                :rows="visible" :projects="projects" :project="selectedProject" :selecting="selecting" :checked="checkedKeys" :busy="busy"
                @open="selectGroup" @edit="edit" @batch="startBatch" @check="checkRow" />
              <div v-else :class="['cap-resources', { 'cap-grid': kind === 'skill' && layout === 'grid' }]">
                  <article
                    v-for="g in visible"
                    :key="g.name"
                    class="cap-resource"
                    :data-checked="(selecting && groupCheckedState(g) === true) || undefined"
                    :data-selecting="selecting || undefined"
                  >
                    <div class="cap-resource-row">
                      <span v-if="selecting" class="cap-resource-check" @click.stop>
                        <BCheckbox
                          size="sm"
                          :label="t('选择 ') + g.name"
                          :model-value="groupCheckedState(g)"
                          @update:model-value="checkRow(g.installs, $event)"
                        />
                      </span>
                      <button
                        type="button"
                        class="cap-resource-link"
                        :aria-label="(selecting ? t('选择 ') : t('查看 ')) + g.name"
                        :data-name="g.name"
                        :aria-current="!selecting && splitMcp && group?.name === g.name ? 'true' : undefined"
                        @click="selecting ? checkRow(g.installs, groupCheckedState(g) !== true) : selectGroup(g.name)"
                      >
                        <span class="cap-resource-copy"
                          ><strong>{{ g.name }}</strong
                          ><small
                            v-if="kind === 'skill' && (g.installs[0]!.item as CapabilitySkill).description"
                            class="cap-summary"
                            >{{ (g.installs[0]!.item as CapabilitySkill).description }}</small
                          >
                          <small class="cap-agents"
                            ><AgentIcon
                              v-for="id in [
                                ...new Set(g.installs.map((i) => i.inventory.context.agentId)),
                              ].slice(0, 5)"
                              :key="id"
                              :agent="id"
                            />{{
                              g.installs.length > 1
                                ? g.installs.length + t(' 个来源')
                                : scopeLabel(g.installs[0]!.item.origin)
                            }}<span v-if="kind === 'mcp'">
                              · {{ (g.installs[0]!.item as CapabilityMcp).transport }}</span
                            ><span v-if="g.drift || g.stateDrift" class="cap-drift">{{ t('同名差异') }}</span
                            ><span v-if="g.installs.every((i) => i.item.enabled === false)">{{ t('已停用') }}</span></small
                          > </span
                        ><ChevronRight v-if="!splitMcp && !selecting" aria-hidden="true" />
                      </button>
                    </div>
                    <div v-if="selecting && g.installs.length > 1" class="cap-checks">
                      <div v-for="inst in g.installs" :key="inst.key" class="cap-check-item" :title="inst.item.path">
                        <BCheckbox
                          size="sm"
                          :label="inst.inventory.agentName + ' · ' + scopeLabel(inst.item.origin)"
                          :model-value="checkedKeys.includes(inst.key)"
                          @update:model-value="toggle(inst.key, $event)"
                        />
                      </div>
                    </div>
                  </article>
              </div>
              <div v-if="!busy && !issues.length && !visible.length" class="capability-empty illustrated-empty-state">
                <EmptyStateIllustration scene="capabilitiesEmpty" />
                <span>{{
                  filtered
                    ? t('没有符合筛选条件的安装')
                    : kind === 'skill'
                      ? t('没有发现已安装的 Skill')
                      : t('没有发现 MCP 配置')
                }}</span
                ><BButton v-if="filtered" variant="ghost" size="sm" @click="clearFilters">{{ t('清除筛选') }}</BButton>
              </div>
            </div>
          </BScrollArea>
          <BScrollArea v-if="group" :key="group.name" class="cap-scroll cap-detail-scroll" :label="group.name + t(' 详情')">
            <CapabilityResourceDetail
              :kind="kind"
              :group="group"
              :show-title="splitMcp"
              :busy="busy"
              :active="open && view === 'installed'"
              @edit="edit"
              @batch="startBatch"
              @legacy="openLegacy"
            />
          </BScrollArea>
        </div>
      </div>
      <BScrollArea v-if="visited.has('market')" v-show="view === 'market'" class="cap-scroll" :label="t('发现')">
        <CapabilityDiscovery
          ref="discoveryRef"
          :kind="kind"
          :active="open && view === 'market'"
          :context-id="contextKey"
          :can-install="agents.some((a) => a.supported)"
          :installed="installedNames"
          @skill="marketInstall = { skill: $event, mcp: null }"
          @mcp="marketInstall = { skill: null, mcp: $event }"
        />
      </BScrollArea>
      <BScrollArea v-if="visited.has('sources')" v-show="view === 'sources'" class="cap-scroll" :label="t('扫描来源')">
        <CapabilitySources :inventories="inventories" :kind="kind" />
      </BScrollArea>
      <BScrollArea v-if="nativeSession && visited.has('runtime')" v-show="view === 'runtime'" class="cap-scroll" :label="t('运行时')">
        <CapabilityRuntime :session="nativeSession" :kind="kind" />
      </BScrollArea>
      <BScrollArea v-if="visited.has('groups')" v-show="view === 'groups'" class="cap-scroll" :label="t('技能包')">
        <CapabilitySkillGroups ref="skillGroupsRef" :selected="presetMembers" :active="open && view === 'groups'" @use="useGroup" @count="groupCount = $event" />
      </BScrollArea>
      <CapabilityInstructionsPanel
        v-if="visited.has('instructions')"
        v-show="view === 'instructions'"
        ref="instructionsRef"
        :active="open && view === 'instructions'"
        :agents="agents"
        :projects="projects"
        :session="session"
        @count="instructionCount = $event"
      />
    </section>
    <CapabilitySidebar
      :id="sidebarId"
      :collapsed="sidebarCollapsed"
      :width="clampedSidebarWidth"
      :min-width="SIDEBAR_MIN_WIDTH"
      :max-width="sidebarMaxWidth"
      :page="sidebarPage"
      :views="views"
      :agent="agent"
      :agents="agentOptions"
      :scope="scope"
      :projects="projectOptions"
      :session="!!session"
      @navigate="navigate"
      @agent="setAgent"
      @scope="setScope"
      @update:width="sidebarWidth = $event"
      @reset-width="sidebarWidth = SIDEBAR_DEFAULT_WIDTH"
    />
  </section>
  <BSheet
    v-if="choose"
    :open="true"
    :title="choose.role === 'recovery' ? t('选择恢复记录的范围') : t('选择安装位置')"
    description=""
    side="right"
    @update:open="!$event && (choose = null)"
  >
    <div class="cap-stack">
      <template v-if="choose.role !== 'recovery'"
        ><BButton
          v-for="dest in targets.filter((d) => !d.inventory.context.archived)"
          :key="dest.key"
          class="cap-choice"
          variant="ghost"
          @click="finishChoose(dest.inventory, dest.target.id)"
          ><AgentIcon :agent="dest.inventory.context.agentId" /><span
            >{{ dest.inventory.agentName }} · {{ dest.target.label
            }}<small>{{ dest.target.path }}</small></span
          ></BButton
        ></template
      >
      <template v-else
        ><BButton
          v-for="slice in inventories"
          :key="slice.context.id"
          variant="ghost"
          @click="finishChoose(slice)"
          ><History aria-hidden="true" />{{ slice.agentName }} · {{ slice.context.cwd }}</BButton
        ></template
      >
    </div>
  </BSheet>
  <CapabilityManagerPanel
    v-if="editor"
    :open="true"
    :session="editor.inventory.context"
    :sessions="sessions"
    :report="editor.inventory.report"
    :kind="editor.role"
    :item="editor.item"
    :importing="!!editor.importing"
    :initial-skill="editor.skill"
    :initial-mcp="editor.mcp"
    :preferred-target="editor.targetId"
    @update:open="!$event && (editor = null)"
    @changed="changed"
  />
  <McpConfigurationPanel
    v-if="legacy"
    :open="true"
    :session="legacy.session"
    :sessions="sessions"
    :target="legacy.item"
    :revision="legacy.inventory.report.revision"
    @update:open="!$event && (legacy = null)"
    @changed="changed"
  />
  <CapabilityBatchPanel
    v-if="batch"
    :kind="kind"
    :action="batch.action"
    :sources="batch.sources"
    :inventories="inventories"
    :agents="agents"
    :projects="projects"
    :sessions="sessions"
    @changed="changed"
    @recovery="showRecovery"
    @close="batch = null"
  />
  <CapabilityMarketInstallSheet
    v-if="marketInstall"
    :open="true"
    :kind="kind"
    :skill="marketInstall.skill"
    :mcp="marketInstall.mcp"
    :agents="agents"
    :projects="projects"
    :inventories="catalog"
    :sessions="sessions"
    :default-agent="agent"
    :default-scope="scope"
    @changed="changed"
    @close="marketInstall = null"
  />
</template>
<style>
.cap-workbench {
  display: flex;
  min-width: 0;
  min-height: 0;
  height: 100%;
  color: var(--au-text);
  font-size: 13px;
  container-type: inline-size;
}
.cap-content,
.cap-installed {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.cap-content {
  container: capability-content / inline-size;
  background: var(--au-surface);
}
.cap-head,
.cap-head-actions,
.cap-page-heading,
.cap-actions,
.cap-action-line,
.cap-agent,
.cap-agents,
.cap-progress {
  display: flex;
  align-items: center;
  gap: 6px;
}
.cap-actions {
  justify-content: space-between;
  flex-wrap: wrap;
}
.cap-action-line {
  flex-wrap: wrap;
  min-width: 0;
}
.cap-head {
  flex: none;
  justify-content: space-between;
  min-height: 44px;
  padding: 5px 8px;
  border-bottom: 1px solid var(--au-line);
}
.cap-head-actions { flex: none; }
.cap-page-heading { flex: 1; min-width: 0; }
.cap-head[data-inventory] { justify-content: flex-start; gap: 6px; }
.cap-head { min-height: 48px; }
.cap-head-actions { margin-inline-start: auto; gap: 4px; }
.cap-search { flex: 1 1 160px; min-width: 60px; max-width: 260px; }
.cap-list-controls, .cap-view-mode, .cap-batch-mode { display: flex; align-items: center; gap: 6px; }
.cap-list-controls { flex: none; }
.cap-list-controls .au-select-button { font-size: 12px; padding: 4px 8px; min-height: 29px; }
.cap-view-mode { padding: 2px; gap: 1px; border: 1px solid var(--au-line); border-radius: var(--au-radius-small); }
.cap-view-mode .au-button { width: 26px; min-height: 25px; height: 25px; }
.cap-view-mode .au-button[aria-pressed='true'] { background: var(--au-selection-surface); color: var(--au-text); }
.cap-batch-mode { color: var(--au-text-secondary); font-size: 12px; white-space: nowrap; }
.cap-head .cap-compact-filters { display: none; }
.cap-head .lucide { --au-icon-size: 15px; }
.cap-head h2 {
  min-width: 0;
  margin: 0 4px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  font-weight: 550;
}
.cap-current-context { padding: 2px 8px 0; }
.cap-current-context .au-button {
  max-width: 100%;
  overflow: hidden;
  padding: 3px 4px;
  font-size: 12px;
  font-weight: 400;
  color: var(--au-text-secondary);
}
.cap-notices {
  flex: none;
  display: block;
  padding-inline: 12px;
}
.cap-notices > .au-scroll-area-viewport {
  height: auto;
  max-height: 160px;
}
.cap-notices > .au-scroll-area-viewport > .au-scroll-area-content {
  min-height: 0;
}
.cap-inventory-body {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
}
.cap-inventory-body[data-split] {
  display: grid;
  grid-template-columns: clamp(184px, 36%, 320px) minmax(0, 1fr);
}
.cap-inventory-body[data-split] .cap-detail-scroll { border-inline-start: 1px solid var(--au-line); }
.cap-scroll {
  min-width: 0;
  min-height: 0;
  flex: 1;
}
.cap-scroll > .au-scroll-area-viewport > .au-scroll-area-content {
  padding: 12px 14px 24px;
  min-width: 0;
}
.cap-stack {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.cap-stack p,
.cap-stack h3,
.cap-section h4 {
  margin: 0;
  overflow-wrap: anywhere;
}
.cap-section h4 {
  margin-block: 8px;
  color: var(--au-text-secondary);
}
.cap-agents,
.cap-meta,
.capability-path,
.cap-workbench small {
  color: var(--au-text-secondary);
  font-size: 12px;
}
.capability-path {
  font: 12px/1.6 var(--au-font-mono);
  overflow-wrap: anywhere;
}
.cap-resources {
  display: grid;
  gap: 3px;
  min-width: 0;
}
.cap-grid {
  grid-template-columns: repeat(auto-fit, minmax(min(210px, 100%), 1fr));
  gap: 8px;
}
.cap-grid .cap-resource {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-control);
  transition: background-color 120ms ease, border-color 120ms ease;
}
.cap-grid .cap-resource[data-checked] {
  border-color: color-mix(in srgb, var(--au-accent) 45%, var(--au-line));
  background: var(--au-selection-surface);
}
.cap-resource {
  min-width: 0;
  border-radius: var(--au-radius-control, 8px);
  transition: background-color 120ms ease;
}
.cap-resource[data-checked] {
  background: var(--au-selection-surface);
}
.cap-resource-row {
  display: flex;
  align-items: center;
  min-width: 0;
  flex: 1;
}
.cap-grid .cap-resource-row {
  align-items: flex-start;
}
.cap-resource-check {
  flex: none;
  display: inline-flex;
  align-items: center;
  padding-inline-start: 10px;
}
.cap-grid .cap-resource-check {
  padding: 12px 0 0 12px;
}
.cap-resource-check .au-field { gap: 0; }
.cap-resource-check .au-choice {
  grid-template-columns: var(--au-choice-mark-size);
  gap: 0;
  min-height: 0;
  padding: 2px;
  align-items: center;
  justify-content: center;
}
.cap-resource-check .au-choice-mark { margin-block-start: 0; }
.cap-resource-check .au-choice-text {
  position: absolute;
  width: 1px;
  height: 1px;
  clip-path: inset(50%);
  overflow: hidden;
  white-space: nowrap;
}
.cap-resource-link,
.cap-choice {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  text-align: start;
}
.cap-resource-link {
  flex: 1;
  min-width: 0;
  padding: 9px 10px;
  font: inherit;
  border: 0;
  color: inherit;
  background: transparent;
  cursor: pointer;
  border-radius: var(--au-radius-control, 8px);
  transition: background-color 120ms ease;
}
.cap-resource[data-selecting] .cap-resource-link:hover {
  background: transparent;
}
.cap-resource[data-selecting]:not([data-checked]):hover {
  background: var(--au-surface-muted);
}
.cap-grid .cap-resource-link {
  flex: 1;
  padding: 12px;
  border-radius: inherit;
}
.cap-grid .cap-resource[data-selecting] .cap-resource-link {
  padding-inline-start: 8px;
}
.cap-resource-link:hover {
  background: var(--au-surface-muted);
}
.cap-resource-link[aria-current='true'] {
  background: var(--au-selection-surface);
}
.cap-resource-link:focus-visible {
  outline: 2px solid var(--au-accent);
  outline-offset: -2px;
}
.cap-resource-copy,
.cap-choice > span {
  display: grid;
  min-width: 0;
  flex: 1;
  gap: 4px;
  overflow-wrap: anywhere;
}
.cap-resource-link > .lucide {
  width: 14px;
  color: var(--au-text-tertiary);
}
.cap-resource-copy > strong {
  font-weight: 550;
}
.cap-summary {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  line-height: 1.5;
}
.cap-agents {
  flex-wrap: wrap;
  gap: 5px;
}
.cap-agents img,
.cap-agents svg {
  width: 13px;
  height: 13px;
}
.cap-drift {
  color: var(--au-warning);
}
.capability-item {
  display: grid;
  gap: 8px;
  padding: 12px 0;
  border-bottom: 1px solid var(--au-line);
  font-size: 13px;
  line-height: 1.5;
  min-width: 0;
}
.cap-progress,
.capability-empty {
  padding: 14px 0;
  color: var(--au-text-secondary);
  font-size: 13px;
}
.capability-empty {
  display: grid;
  justify-items: center;
  gap: 8px;
  text-align: center;
}
.capability-error {
  color: var(--au-danger);
  font-size: 13px;
  overflow-wrap: anywhere;
}
.capability-body { max-height: 440px; }
.capability-body pre {
  margin: 0;
  padding: 12px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: var(--au-surface-muted);
  border-radius: var(--au-radius-small);
  font: 12px/1.6 var(--au-font-mono);
  user-select: text;
}
.capability-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.cap-checks {
  display: grid;
  gap: 2px;
  padding: 6px 12px 8px 34px;
  border-top: 1px solid var(--au-line);
}
.cap-check-item .au-choice {
  min-height: 26px;
  padding: 2px 0;
}
.cap-selection {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 6px 10px;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-small);
  background: var(--au-bg);
  transition: background-color 120ms ease, border-color 120ms ease;
}
.cap-selection[data-has-selection] {
  background: color-mix(in srgb, var(--au-accent) 7%, var(--au-surface));
  border-color: color-mix(in srgb, var(--au-accent) 26%, var(--au-line));
}
.cap-selection-left,
.cap-selection-right {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.cap-selection-all {
  display: inline-flex;
  align-items: center;
}
.cap-selection-all .au-choice {
  min-height: 28px;
  padding: 2px 4px;
  font-size: 13px;
}
.cap-selection-count {
  color: var(--au-text-secondary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.cap-selection[data-has-selection] .cap-selection-count {
  color: var(--au-text);
  font-weight: 500;
}
.cap-selection-right {
  margin-inline-start: auto;
  gap: 6px;
}
.cap-selection-right .au-button .lucide {
  width: 14px;
  height: 14px;
}
@container capability-content (max-width: 660px) {
  .cap-head[data-inventory] { flex-wrap: wrap; }
  .cap-list-controls { flex-wrap: wrap; order: 1; width: 100%; }
  .cap-search { flex: 1; max-width: none; }
}
@container capability-content (max-width: 399px) {
  .cap-head { padding: 5px; gap: 2px; }
  .cap-head[data-inventory] { gap: 2px; }
  .cap-head-actions { gap: 1px; }
  .cap-head .cap-compact-filters { display: inline-flex; }
  .cap-head:not([data-filters-open]) .cap-list-controls { display: none; }
  .cap-head-actions .au-button[data-icon-only], .cap-compact-filters.au-button { width: 29px; min-width: 29px; }
  .cap-scroll > .au-scroll-area-viewport > .au-scroll-area-content { padding-inline: 8px; }
}
</style>
