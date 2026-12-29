<script setup lang="ts">
import { t } from '../i18n'
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { setDragCursor } from '../drag-cursor'
import {
  BAlertDialog,
  BButton,
  BComboBox,
  BPopover,
  BScrollArea,
  BSelectButton,
  BSheet,
  BSpinner,
} from '@buddy-ui/vue'
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Code2,
  Eye,
  FileText,
  Folder,
  Globe,
  Link2,
  Lock,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  Undo2,
  X,
} from '@lucide/vue'
import type {
  EffectiveInstructionChain,
  InstructionDiagnostic,
  InstructionDocument,
  InstructionOperationPlan,
  InstructionRuleProfile,
  InstructionScanReport,
} from '@kona/shared/agent-instructions'
import { instructionSurfaceKey } from '@kona/shared/agent-instructions'
import type { AgentInfo, Project, Session } from '@kona/shared/protocol'
import {
  bindingRoleLabel,
  computeLineDiff,
  evidenceLabel,
  formatInstructionSize,
  formatInstructionTime,
  globalPathHint,
  instructionAgentIconId,
} from '../instruction-diff'
import { useAppToast } from '../toast'
import ActionButton from './ActionButton.vue'
import AgentIcon from './AgentIcon.vue'
import EmptyStateIllustration from './EmptyStateIllustration.vue'
import MarkdownMessage from './MarkdownMessage.vue'
import { workbenchPreferences } from '../workbench-preferences'
const CodeEditor = defineAsyncComponent(() => import('@kona/editor/CodeEditor.vue'))

const props = defineProps<{
  active: boolean
  agents: AgentInfo[]
  projects: Project[]
  session: Session | null
}>()

const emit = defineEmits<{ count: [number] }>()
const toast = useAppToast()

const rootEl = ref<HTMLElement>()
const rootWidth = ref(0)
const narrow = ref(false)
let resizeObserver: ResizeObserver | undefined

const TREE_DEFAULT_WIDTH = 232
const TREE_MIN_WIDTH = 168
const TREE_MAX_WIDTH = 400
const treeWidth = ref(TREE_DEFAULT_WIDTH)
try {
  const saved = Number(localStorage.getItem('kona.instructions.tree-width'))
  if (Number.isFinite(saved) && saved >= TREE_MIN_WIDTH && saved <= TREE_MAX_WIDTH) {
    treeWidth.value = Math.round(saved)
  }
} catch {}
watch(treeWidth, value => {
  try { localStorage.setItem('kona.instructions.tree-width', String(value)) } catch {}
})
const treeMaxWidth = computed(() =>
  rootWidth.value > 0
    ? Math.max(TREE_MIN_WIDTH + 20, Math.min(TREE_MAX_WIDTH, Math.floor(rootWidth.value * 0.48)))
    : TREE_MAX_WIDTH,
)
const clampedTreeWidth = computed(() =>
  Math.max(TREE_MIN_WIDTH, Math.min(treeMaxWidth.value, treeWidth.value)),
)
const treeResizeHandle = ref<HTMLElement>()
const treeDragging = ref(false)
const treeDragCursorToken = Symbol('inst-tree-resize')
let treePointerId: number | null = null
let treeStartX = 0
let treeStartWidth = 0

function updateTreeWidth(next: number): void {
  treeWidth.value = Math.round(Math.max(TREE_MIN_WIDTH, Math.min(treeMaxWidth.value, next)))
}
function onTreeResizeDown(event: PointerEvent): void {
  if (event.button !== 0 || !event.isPrimary || treePointerId !== null || narrow.value) return
  event.preventDefault()
  treePointerId = event.pointerId
  treeStartX = event.clientX
  treeStartWidth = clampedTreeWidth.value
  treeDragging.value = true
  setDragCursor(treeDragCursorToken, 'col-resize')
  treeResizeHandle.value?.focus({ preventScroll: true })
  treeResizeHandle.value?.setPointerCapture(event.pointerId)
}
function onTreeResizeMove(event: PointerEvent): void {
  if (event.pointerId === treePointerId) updateTreeWidth(treeStartWidth + event.clientX - treeStartX)
}
function finishTreeResize(): void {
  const id = treePointerId
  treePointerId = null
  treeDragging.value = false
  setDragCursor(treeDragCursorToken, null)
  if (id !== null && treeResizeHandle.value?.hasPointerCapture(id)) {
    treeResizeHandle.value.releasePointerCapture(id)
  }
}
function onTreeResizeUp(event: PointerEvent): void {
  if (event.pointerId === treePointerId) {
    onTreeResizeMove(event)
    finishTreeResize()
  }
}
function onTreeResizeCancel(): void {
  if (treePointerId !== null) updateTreeWidth(treeStartWidth)
  finishTreeResize()
}
function onTreeResizeKey(event: KeyboardEvent): void {
  if (event.key === 'Escape' && treeDragging.value) {
    event.preventDefault()
    event.stopPropagation()
    onTreeResizeCancel()
    return
  }
  if (event.ctrlKey || event.metaKey || event.altKey || treeDragging.value) return
  const step = event.shiftKey ? 32 : 8
  if (event.key === 'ArrowLeft') updateTreeWidth(clampedTreeWidth.value - step)
  else if (event.key === 'ArrowRight') updateTreeWidth(clampedTreeWidth.value + step)
  else if (event.key === 'Home') updateTreeWidth(TREE_MIN_WIDTH)
  else if (event.key === 'End') updateTreeWidth(treeMaxWidth.value)
  else return
  event.preventDefault()
}

const report = shallowRef<InstructionScanReport | null>(null)
const loading = ref(false)
const error = ref('')
const selectedScope = ref('global')
const expandedScopes = ref(new Set<string>(['global']))
const selectedDoc = shallowRef<InstructionDocument | null>(null)
const content = ref('')
const contentLoading = ref(false)
const contentTruncated = ref(false)
const rawMode = ref(false)
const selectedSurfaceKey = ref('')
const targetDirectory = ref('')
const chain = shallowRef<EffectiveInstructionChain | null>(null)

// Popover open states (BPopover is controlled)
const bindingsOpen = ref(false)
const chainOpen = ref(false)

// Editor state
const editorActive = ref(false)
const editorPath = ref('')
const editorDraft = ref('')
const editorBaseline = ref('')
const editorExpectedHash = ref<string | null>(null)
const editorDirty = computed(() => editorActive.value && editorDraft.value !== editorBaseline.value)

// Create dialog state
const createOpen = ref(false)
const createDirectory = ref('')
const createFileName = ref('AGENTS.md')
const createGlobalPath = ref('')

// Plan preview dialog state
const plan = shallowRef<InstructionOperationPlan | null>(null)
const applying = ref(false)

// Undo state
const lastUndo = ref<{ operationId: string; label: string } | null>(null)
const restoring = ref(false)

// Unsaved discard confirmation
const discardDialogOpen = ref(false)
let pendingDiscardAction: (() => void) | null = null

let readGeneration = 0
let chainGeneration = 0
let initialized = false

const documents = computed(() => report.value?.documents ?? [])
const profiles = computed(() => report.value?.profiles ?? [])
const diagnostics = computed(() => report.value?.diagnostics ?? [])
const scannedRoots = computed(() => report.value?.scannedRoots ?? [])

const globalCount = computed(() => documents.value.filter(doc => doc.scope === 'user').length)
const projectCounts = computed(() => {
  const map: Record<string, number> = {}
  for (const root of scannedRoots.value) {
    map[root] = documents.value.filter(doc => doc.scope === 'project' && doc.projectRoot === root).length
  }
  return map
})

const scopeItems = computed(() => [
  { key: 'global', label: t('全局指令'), path: '', count: globalCount.value, isGlobal: true },
  ...scannedRoots.value.map(root => {
    const matched = props.projects.find(project => project.path === root)
    const fallbackName = root.replaceAll('\\', '/').split('/').filter(Boolean).at(-1) ?? root
    return {
      key: root,
      label: matched?.name ?? fallbackName,
      path: root,
      count: projectCounts.value[root] ?? 0,
      isGlobal: false,
    }
  }),
])

const projectScope = computed(() => selectedScope.value !== 'global')

function docsForScope(scope: string): InstructionDocument[] {
  return documents.value.filter(doc =>
    scope === 'global' ? doc.scope === 'user' : doc.scope === 'project' && doc.projectRoot === scope,
  )
}

function docSubLabel(doc: InstructionDocument): string {
  if (doc.scope === 'user') return globalPathHint(doc.path)
  return doc.relativeDirectory && doc.relativeDirectory !== '.' ? doc.relativeDirectory : ''
}

function docDescription(doc: InstructionDocument): string {
  const details = [doc.path]
  if (doc.linkBroken) details.push(t('链接失效'))
  else if (doc.linked) details.push(doc.linkTarget || t('符号链接'))
  if (doc.readOnly) details.push(t('只读'))
  return details.join(' · ')
}

const installedAgentIds = computed(() => new Set(props.agents.filter(a => a.installed).map(a => a.id)))

const profileOptions = computed(() => {
  const installed = profiles.value.filter(profile => {
    const iconId = instructionAgentIconId(profile.platformId, profile.key.productId)
    return installedAgentIds.value.has(iconId as AgentInfo['id'])
  })
  const source = installed.length ? installed : profiles.value
  return source.map(profile => ({
    value: instructionSurfaceKey(profile.key),
    label: profile.displayName,
  }))
})

const selectedProfile = computed<InstructionRuleProfile | null>(
  () => profiles.value.find(profile => instructionSurfaceKey(profile.key) === selectedSurfaceKey.value) ?? null,
)

const targetDirectories = computed(() => {
  if (!projectScope.value) return []
  return (report.value?.directories ?? [])
    .filter(dir => dir.projectRoot === selectedScope.value)
    .map(dir => dir.path)
    .sort((a, b) => a.localeCompare(b))
})

const targetDirectoryOptions = computed(() =>
  targetDirectories.value.map(path => ({
    value: path,
    label: path === selectedScope.value ? '.' : path.slice(selectedScope.value.length + 1),
  })),
)

const projectFileNames = computed(() => {
  const names = new Set<string>()
  for (const profile of profiles.value) {
    for (const candidate of [
      ...profile.projectFileCandidates,
      ...profile.projectFallbacks,
      ...profile.localOverlayCandidates,
      ...(profile.overrideCandidates ?? []),
    ]) {
      const name = candidate.split(/[\\/]/).at(-1)
      if (name) names.add(name)
    }
  }
  return [...names].sort((a, b) => {
    if (a === 'AGENTS.md') return -1
    if (b === 'AGENTS.md') return 1
    if (a === 'CLAUDE.md') return -1
    if (b === 'CLAUDE.md') return 1
    return a.localeCompare(b)
  })
})

const availableGlobalOptions = computed(() => {
  const existing = new Set(documents.value.filter(doc => doc.scope === 'user').map(doc => doc.path))
  const seen = new Set<string>()
  const options: { value: string; label: string }[] = []
  for (const profile of profiles.value) {
    for (const path of profile.globalPaths) {
      if (existing.has(path) || seen.has(path)) continue
      seen.add(path)
      options.push({ value: path, label: `${profile.displayName} · ${globalPathHint(path)}/${path.split(/[\\/]/).at(-1)}` })
    }
  }
  return options
})

const bindingTools = computed(() => {
  if (!selectedDoc.value) return []
  const seen = new Set<string>()
  return selectedDoc.value.bindings.flatMap(binding => {
    const key = instructionSurfaceKey(binding.surface)
    if (seen.has(key)) return []
    seen.add(key)
    const profile = profiles.value.find(item => instructionSurfaceKey(item.key) === key)
    return [{
      key,
      label: profile?.displayName ?? binding.surface.productId,
      iconId: instructionAgentIconId(profile?.platformId, binding.surface.productId),
      role: binding.role,
      status: binding.status,
    }]
  })
})

const bindingSummary = computed(() => {
  const first = bindingTools.value[0]
  if (!first) return ''
  return bindingTools.value.length === 1 ? first.label : `${first.label} +${bindingTools.value.length - 1}`
})

const docBridged = computed(() => selectedDoc.value?.bindings.some(b => b.status === 'bridged') ?? false)
const docMetadata = computed(() => {
  if (!selectedDoc.value) return ''
  return [
    formatInstructionSize(selectedDoc.value.size),
    formatInstructionTime(selectedDoc.value.modifiedAt),
  ].filter(Boolean).join(' · ')
})

const canEditDoc = computed(() => Boolean(
  selectedDoc.value
  && !selectedDoc.value.readOnly
  && !selectedDoc.value.linked
  && !selectedDoc.value.contentTruncated
  && !selectedDoc.value.encodingInvalid
  && !contentLoading.value,
))

const canDeleteDoc = computed(() => Boolean(
  selectedDoc.value && !(selectedDoc.value.scope === 'user' && selectedDoc.value.linked),
))

const canBridgeDoc = computed(() => Boolean(
  selectedDoc.value
  && selectedDoc.value.scope === 'project'
  && selectedDoc.value.fileName === 'AGENTS.md'
  && !selectedDoc.value.linkBroken,
))

const scopeDiagnostics = computed(() => {
  if (!projectScope.value) return []
  const root = selectedScope.value
  return diagnostics.value.filter(diag =>
    diag.paths.some(path => path === root || path.startsWith(`${root}/`) || path.startsWith(`${root}\\`)),
  )
})

const planDiffRows = computed(() =>
  plan.value ? computeLineDiff(plan.value.beforeText, plan.value.afterText) : [],
)

const planTitle = computed(() => {
  if (!plan.value) return ''
  if (plan.value.intent === 'delete') return t('确认删除指令')
  if (plan.value.intent === 'bridge') return t('确认创建 CLAUDE.md 桥接')
  return plan.value.created ? t('确认新建指令') : t('确认保存指令')
})

const planActionLabel = computed(() => {
  if (!plan.value) return t('确认')
  if (plan.value.intent === 'delete') return t('删除')
  if (plan.value.intent === 'bridge') return t('创建桥接')
  return plan.value.created ? t('创建文件') : t('保存修改')
})

const showTreePane = computed(() => !narrow.value || (!selectedDoc.value && !editorActive.value))
const showMainPane = computed(() => !narrow.value || Boolean(selectedDoc.value || editorActive.value))

function formatError(cause: unknown, fallback: string): string {
  const message = cause instanceof Error ? cause.message : String(cause ?? '')
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') || fallback
}

function joinPath(root: string, child: string): string {
  const separator = root.includes('\\') ? '\\' : '/'
  return `${root.replace(/[\\/]$/, '')}${separator}${child}`
}

function guardUnsaved(action: () => void): void {
  if (!editorDirty.value) {
    action()
    return
  }
  pendingDiscardAction = action
  discardDialogOpen.value = true
}

function confirmDiscard(): void {
  discardDialogOpen.value = false
  editorActive.value = false
  const action = pendingDiscardAction
  pendingDiscardAction = null
  action?.()
}

function cancelDiscard(): void {
  discardDialogOpen.value = false
  pendingDiscardAction = null
}

function toggleScopeExpand(scope: string): void {
  const next = new Set(expandedScopes.value)
  if (next.has(scope)) next.delete(scope)
  else next.add(scope)
  expandedScopes.value = next
}

function selectScope(scope: string): void {
  guardUnsaved(() => {
    editorActive.value = false
    selectedScope.value = scope
    const nextExpanded = new Set(expandedScopes.value)
    nextExpanded.add(scope)
    expandedScopes.value = nextExpanded
    if (scope !== 'global') targetDirectory.value = scope
    else chain.value = null
    const list = docsForScope(scope)
    if (!narrow.value && list[0]) {
      void loadDocument(list[0])
    } else {
      selectedDoc.value = null
      content.value = ''
      contentTruncated.value = false
    }
  })
}

async function loadDocument(doc: InstructionDocument): Promise<void> {
  const gen = ++readGeneration
  selectedDoc.value = doc
  rawMode.value = false
  contentLoading.value = true
  error.value = ''
  if (doc.projectRoot) {
    selectedScope.value = doc.projectRoot
    const nextExpanded = new Set(expandedScopes.value)
    nextExpanded.add(doc.projectRoot)
    expandedScopes.value = nextExpanded
    targetDirectory.value = !doc.relativeDirectory || doc.relativeDirectory === '.'
      ? doc.projectRoot
      : joinPath(doc.projectRoot, doc.relativeDirectory)
  } else {
    selectedScope.value = 'global'
  }
  try {
    const result = await window.desktop!.readInstruction(doc.path)
    if (gen !== readGeneration) return
    content.value = result.content
    contentTruncated.value = result.truncated
    selectedDoc.value = result.document
  } catch (cause) {
    if (gen !== readGeneration) return
    content.value = ''
    contentTruncated.value = false
    error.value = formatError(cause, t('无法读取指令文件。'))
  } finally {
    if (gen === readGeneration) contentLoading.value = false
  }
}

function handleSelectDocument(doc: InstructionDocument): void {
  guardUnsaved(() => {
    editorActive.value = false
    void loadDocument(doc)
  })
}

async function refreshChain(): Promise<void> {
  const gen = ++chainGeneration
  if (!selectedProfile.value || !projectScope.value || !targetDirectory.value) {
    chain.value = null
    return
  }
  try {
    const next = await window.desktop!.effectiveInstructionChain(
      selectedProfile.value.key,
      selectedScope.value,
      targetDirectory.value,
      true,
    )
    if (gen === chainGeneration) chain.value = next
  } catch {
    if (gen === chainGeneration) chain.value = null
  }
}

async function reload(preferredPath?: string): Promise<void> {
  if (!window.desktop?.scanInstructions) return
  loading.value = true
  error.value = ''
  try {
    const next = await window.desktop.scanInstructions()
    report.value = next
    emit('count', next.documents.length)

    if (!initialized) {
      initialized = true
      const sessionProject = props.session?.cwd
        ? next.scannedRoots.find(root => props.session!.cwd === root || props.session!.cwd.startsWith(`${root}/`) || props.session!.cwd.startsWith(`${root}\\`))
        : undefined
      if (sessionProject) {
        selectedScope.value = sessionProject
        expandedScopes.value = new Set(['global', sessionProject])
        targetDirectory.value = sessionProject
      }
    }

    if (selectedScope.value !== 'global' && !next.scannedRoots.includes(selectedScope.value)) {
      selectedScope.value = 'global'
    }

    const wantedPath = preferredPath ?? selectedDoc.value?.path
    const matched = wantedPath ? next.documents.find(item => item.path === wantedPath) : undefined
    if (matched) {
      await loadDocument(matched)
    } else if (!narrow.value && !editorActive.value) {
      const first = docsForScope(selectedScope.value)[0] ?? next.documents[0] ?? null
      if (first) await loadDocument(first)
      else {
        selectedDoc.value = null
        content.value = ''
        contentTruncated.value = false
      }
    } else if (!matched && selectedDoc.value) {
      selectedDoc.value = null
      content.value = ''
      contentTruncated.value = false
    }
    await refreshChain()
  } catch (cause) {
    error.value = formatError(cause, t('扫描 AI 指令失败。'))
  } finally {
    loading.value = false
  }
}

function openCreate(): void {
  guardUnsaved(() => {
    editorActive.value = false
    createDirectory.value = projectScope.value
      ? (targetDirectories.value.includes(targetDirectory.value) ? targetDirectory.value : (targetDirectories.value[0] ?? selectedScope.value))
      : ''
    createFileName.value = projectFileNames.value.includes('AGENTS.md') ? 'AGENTS.md' : (projectFileNames.value[0] ?? 'AGENTS.md')
    createGlobalPath.value = availableGlobalOptions.value[0]?.value ?? ''
    createOpen.value = true
  })
}

function submitCreate(): void {
  const path = projectScope.value
    ? (createDirectory.value && createFileName.value ? joinPath(createDirectory.value, createFileName.value) : '')
    : createGlobalPath.value
  if (!path) return
  createOpen.value = false
  editorPath.value = path
  editorBaseline.value = ''
  editorDraft.value = ''
  editorExpectedHash.value = null
  editorActive.value = true
}

function startEdit(): void {
  if (!selectedDoc.value || !canEditDoc.value) return
  editorPath.value = selectedDoc.value.path
  editorBaseline.value = content.value
  editorDraft.value = content.value
  editorExpectedHash.value = selectedDoc.value.contentHash
  editorActive.value = true
}

function cancelEdit(): void {
  guardUnsaved(() => {
    editorActive.value = false
  })
}

async function reviewWrite(): Promise<void> {
  if (!editorPath.value || !window.desktop?.prepareInstructionWrite) return
  error.value = ''
  try {
    plan.value = await window.desktop.prepareInstructionWrite(
      editorPath.value,
      editorDraft.value,
      editorExpectedHash.value,
    )
  } catch (cause) {
    error.value = formatError(cause, t('生成写入预览失败。'))
  }
}

async function reviewDelete(): Promise<void> {
  if (!selectedDoc.value || !canDeleteDoc.value || !window.desktop?.prepareInstructionDelete) return
  error.value = ''
  try {
    plan.value = await window.desktop.prepareInstructionDelete(
      selectedDoc.value.path,
      selectedDoc.value.contentHash,
    )
  } catch (cause) {
    error.value = formatError(cause, t('生成删除预览失败。'))
  }
}

async function reviewBridge(sourcePath?: string): Promise<void> {
  const source = sourcePath
    ? documents.value.find(doc => doc.path === sourcePath)
    : selectedDoc.value
  if (!source || !window.desktop?.prepareInstructionBridge) return
  error.value = ''
  try {
    plan.value = await window.desktop.prepareInstructionBridge(source.path, source.contentHash)
  } catch (cause) {
    error.value = formatError(cause, t('生成桥接预览失败。'))
  }
}

function closePlan(): void {
  if (applying.value) return
  const id = plan.value?.planId
  plan.value = null
  if (id) void window.desktop?.discardInstructionPlan(id).catch(() => undefined)
}

async function applyPlan(): Promise<void> {
  if (!plan.value || !plan.value.canApply || applying.value || !window.desktop?.applyInstructionPlan) return
  const current = plan.value
  applying.value = true
  error.value = ''
  try {
    const result = await window.desktop.applyInstructionPlan(current.planId)
    plan.value = null
    if (!result.ok) {
      error.value = result.error ?? t('执行变更失败。')
      return
    }
    const name = result.path.split(/[\\/]/).at(-1) ?? result.path
    const actionText = current.intent === 'delete'
      ? t('已删除 {0}', { 0: name })
      : current.intent === 'bridge'
        ? t('已创建 {0} 桥接', { 0: name })
        : current.created ? t('已创建 {0}', { 0: name }) : t('已保存 {0}', { 0: name })
    editorActive.value = false
    lastUndo.value = { operationId: result.operationId, label: actionText }
    toast.notify({ title: actionText, tone: 'success' })
    await reload(current.intent === 'delete' ? undefined : result.path)
  } catch (cause) {
    plan.value = null
    error.value = formatError(cause, t('执行变更失败。'))
  } finally {
    applying.value = false
  }
}

async function undoLast(): Promise<void> {
  if (!lastUndo.value || restoring.value || !window.desktop?.restoreInstruction) return
  const target = lastUndo.value
  restoring.value = true
  error.value = ''
  try {
    const results = await window.desktop.restoreInstruction(target.operationId)
    const failed = results.find(item => !item.ok)
    if (failed) {
      error.value = failed.error ?? t('撤销失败。')
    } else if (!results.length) {
      toast.notify({ title: t('撤销备份已过期'), tone: 'info' })
    } else {
      toast.notify({ title: t('已撤销上次指令变更'), tone: 'success' })
    }
    lastUndo.value = null
    await reload(results[0]?.path)
  } catch (cause) {
    error.value = formatError(cause, t('撤销变更失败。'))
  } finally {
    restoring.value = false
  }
}

function jumpToChainDoc(doc: InstructionDocument): void {
  chainOpen.value = false
  handleSelectDocument(doc)
}

watch(profileOptions, options => {
  if (options.length && !options.some(option => option.value === selectedSurfaceKey.value)) {
    const preferred = props.session?.agentId
      ? options.find(option => {
          const profile = profiles.value.find(p => instructionSurfaceKey(p.key) === option.value)
          return profile && instructionAgentIconId(profile.platformId, profile.key.productId) === props.session!.agentId
        })
      : undefined
    selectedSurfaceKey.value = preferred?.value ?? options[0]!.value
  }
}, { immediate: true })

watch([selectedSurfaceKey, targetDirectory, selectedScope], () => {
  if (props.active) void refreshChain()
})

watch(() => props.active, active => {
  if (active && !report.value) void reload()
  else if (active && !editorActive.value) void refreshChain()
}, { immediate: true })

watch(() => props.projects.map(p => p.path).join('\0'), () => {
  if (props.active && !editorActive.value) void reload()
})

onMounted(() => {
  if (!rootEl.value) return
  resizeObserver = new ResizeObserver(entries => {
    const width = entries[0]?.contentRect.width ?? 0
    if (width > 0) {
      rootWidth.value = width
      narrow.value = width < 620
    }
  })
  resizeObserver.observe(rootEl.value)
})

onBeforeUnmount(() => {
  finishTreeResize()
  resizeObserver?.disconnect()
})

defineExpose({ reload, openCreate })
</script>

<template>
  <div ref="rootEl" class="inst-workbench" :data-narrow="narrow || undefined">
    <aside
      v-show="showTreePane"
      class="inst-tree"
      :style="!narrow ? { width: `${clampedTreeWidth}px` } : undefined"
      :aria-label="t('指令范围列表')"
    >
      <BScrollArea class="inst-tree-scroll" :label="t('指令目录树')">
        <div v-if="loading && !report" class="inst-tree-loading">
          <BSpinner size="sm" :label="t('扫描 AI 指令')" />
          <span>{{ t('扫描中…') }}</span>
        </div>
        <div v-else class="inst-scope-list">
          <section v-for="scope in scopeItems" :key="scope.key" class="inst-scope-group">
            <div class="inst-scope-row" :data-active="selectedScope === scope.key || undefined">
              <button
                type="button"
                class="inst-scope-chevron"
                :aria-expanded="expandedScopes.has(scope.key)"
                :aria-label="t('展开或收起 ') + scope.label"
                @click="toggleScopeExpand(scope.key)"
              >
                <ChevronDown v-if="expandedScopes.has(scope.key)" aria-hidden="true" />
                <ChevronRight v-else aria-hidden="true" />
              </button>
              <button
                type="button"
                class="inst-scope-btn"
                :aria-description="scope.path || undefined"
                @click="selectScope(scope.key)"
              >
                <Globe v-if="scope.isGlobal" class="inst-row-icon" aria-hidden="true" />
                <Folder v-else class="inst-row-icon" aria-hidden="true" />
                <span class="inst-row-label">{{ scope.label }}</span>
                <span class="inst-row-count">{{ scope.count }}</span>
              </button>
            </div>
            <div v-if="expandedScopes.has(scope.key)" class="inst-doc-list">
              <button
                v-for="doc in docsForScope(scope.key)"
                :key="doc.id"
                type="button"
                class="inst-doc-btn"
                :data-active="selectedDoc?.id === doc.id && !editorActive || undefined"
                :aria-description="docDescription(doc)"
                @click="handleSelectDocument(doc)"
              >
                <FileText class="inst-row-icon" aria-hidden="true" />
                <span class="inst-doc-text">
                  <span class="inst-doc-name">{{ doc.fileName }}</span>
                  <span v-if="docSubLabel(doc)" class="inst-doc-sub">{{ docSubLabel(doc) }}</span>
                </span>
                <span class="inst-doc-flags">
                  <AlertTriangle v-if="doc.linkBroken" class="inst-flag-warn" aria-hidden="true" />
                  <Link2 v-else-if="doc.linked" class="inst-flag-muted" aria-hidden="true" />
                  <Lock v-if="doc.readOnly" class="inst-flag-muted" aria-hidden="true" />
                </span>
              </button>
              <div v-if="!docsForScope(scope.key).length" class="inst-doc-empty">{{ t('暂无指令文件') }}</div>
            </div>
          </section>
        </div>
      </BScrollArea>
      <div
        v-if="!narrow"
        ref="treeResizeHandle"
        class="inst-tree-resize"
        role="separator"
        tabindex="0"
        :aria-label="t('指令列表宽度')"
        aria-orientation="vertical"
        :aria-valuemin="TREE_MIN_WIDTH"
        :aria-valuemax="treeMaxWidth"
        :aria-valuenow="clampedTreeWidth"
        :aria-valuetext="t('{0} 像素', { 0: clampedTreeWidth })"
        :data-dragging="treeDragging || undefined"
        :aria-description="t('拖动调整指令列表宽度，双击恢复默认')"
        @pointerdown="onTreeResizeDown"
        @pointermove="onTreeResizeMove"
        @pointerup="onTreeResizeUp"
        @pointercancel="onTreeResizeCancel"
        @lostpointercapture="finishTreeResize"
        @keydown="onTreeResizeKey"
        @dblclick="treeWidth = TREE_DEFAULT_WIDTH"
      />
    </aside>

    <section v-show="showMainPane" class="inst-main" :aria-label="t('指令内容')">
      <div v-if="lastUndo" class="inst-undo-bar" role="status">
        <span>{{ lastUndo.label }}</span>
        <div class="inst-undo-actions">
          <BButton size="sm" variant="ghost" :disabled="restoring" @click="undoLast">
            <Undo2 aria-hidden="true" />{{ t('撤销') }}
          </BButton>
          <ActionButton size="sm" variant="ghost" icon-only :label="t('关闭提示')" @click="lastUndo = null">
            <X aria-hidden="true" />
          </ActionButton>
        </div>
      </div>

      <p v-if="error" role="alert" class="inst-error-bar">{{ error }}</p>

      <!-- Editor Mode -->
      <template v-if="editorActive">
        <header class="inst-doc-header">
          <div class="inst-doc-title-wrap">
            <ActionButton size="sm" variant="ghost" icon-only :label="t('返回预览')" @click="cancelEdit">
              <ChevronLeft aria-hidden="true" />
            </ActionButton>
            <div class="inst-doc-title-copy">
              <strong>{{ editorPath.split(/[\\/]/).at(-1) }}</strong>
              <small>{{ editorPath }}</small>
            </div>
            <span v-if="editorExpectedHash === null" class="inst-pill inst-pill-accent">{{ t('新建') }}</span>
            <span v-else-if="editorDirty" class="inst-pill inst-pill-warn">{{ t('未保存') }}</span>
          </div>
          <div class="inst-doc-actions">
            <BButton size="sm" variant="ghost" @click="cancelEdit">{{ t('取消') }}</BButton>
            <BButton size="sm" variant="primary" :disabled="editorExpectedHash !== null && !editorDirty" @click="reviewWrite">
              {{ t('预览变更') }}
            </BButton>
          </div>
        </header>
        <div class="inst-editor-host">
          <CodeEditor
            :text="editorDraft"
            :path="editorPath"
            :editable="true"
            :wrap="true"
            :tab-size="workbenchPreferences.editorTabSize"
            @change="editorDraft = $event"
            @save="reviewWrite"
          />
        </div>
      </template>

      <!-- Viewer Mode -->
      <template v-else>
        <header v-if="selectedDoc" class="inst-doc-header">
          <div class="inst-doc-title-wrap">
            <ActionButton
              v-if="narrow"
              size="sm"
              variant="ghost"
              icon-only
              :label="t('返回列表')"
              @click="selectedDoc = null"
            >
              <ChevronLeft aria-hidden="true" />
            </ActionButton>
            <div class="inst-doc-title-copy">
              <strong :aria-description="selectedDoc.path">{{ selectedDoc.fileName }}</strong>
              <small>
                <template v-if="docSubLabel(selectedDoc)">{{ docSubLabel(selectedDoc) }} · </template>{{ docMetadata }}
              </small>
            </div>
          </div>

          <div class="inst-doc-actions">
            <BPopover v-if="bindingSummary" v-model:open="bindingsOpen" side="bottom" align="end" :width="240" :label="t('适用工具')">
              <template #trigger>
                <button type="button" class="inst-pill inst-pill-interactive" :aria-description="t('查看适用工具与角色')">
                  <AgentIcon v-if="bindingTools[0]" :agent="bindingTools[0].iconId" class="inst-pill-agent-icon" />
                  <span>{{ bindingSummary }}</span>
                </button>
              </template>
              <div class="inst-bindings-popover">
                <div class="inst-popover-heading">{{ t('适用工具') }}</div>
                <ul class="inst-bindings-list">
                  <li v-for="tool in bindingTools" :key="tool.key" class="inst-binding-item">
                    <AgentIcon :agent="tool.iconId" class="inst-pill-agent-icon" />
                    <span class="inst-binding-name">{{ tool.label }}</span>
                    <span class="inst-binding-role">{{ bindingRoleLabel(tool.role) }}</span>
                  </li>
                </ul>
              </div>
            </BPopover>

            <span v-if="docBridged" class="inst-pill inst-pill-success">{{ t('已桥接') }}</span>
            <span v-if="selectedDoc.linked" class="inst-pill" :aria-description="selectedDoc.linkTarget">
              <Link2 class="inst-pill-icon" aria-hidden="true" />{{ t('链接') }}
            </span>
            <span v-if="selectedDoc.readOnly" class="inst-pill">{{ t('只读') }}</span>
            <span v-if="contentTruncated" class="inst-pill inst-pill-warn">{{ t('已截断') }}</span>
            <span v-if="selectedDoc.encodingInvalid" class="inst-pill inst-pill-danger">{{ t('编码异常') }}</span>

            <ActionButton
              size="sm"
              variant="ghost"
              icon-only
              :label="rawMode ? t('Markdown 预览') : t('查看源码')"
              @click="rawMode = !rawMode"
            >
              <Eye v-if="rawMode" aria-hidden="true" />
              <Code2 v-else aria-hidden="true" />
            </ActionButton>
            <ActionButton
              v-if="canBridgeDoc"
              size="sm"
              variant="ghost"
              icon-only
              :label="t('桥接 CLAUDE.md')"
              @click="reviewBridge()"
            >
              <Link2 aria-hidden="true" />
            </ActionButton>
            <ActionButton
              size="sm"
              variant="ghost"
              icon-only
              :label="t('编辑指令')"
              :disabled="!canEditDoc"
              @click="startEdit"
            >
              <Pencil aria-hidden="true" />
            </ActionButton>
            <ActionButton
              size="sm"
              variant="ghost"
              icon-only
              class="inst-delete-btn"
              :label="t('删除指令')"
              :disabled="!canDeleteDoc"
              @click="reviewDelete"
            >
              <Trash2 aria-hidden="true" />
            </ActionButton>
          </div>
        </header>

        <!-- Project Effective Chain & Diagnostics Bar -->
        <div v-if="projectScope" class="inst-analysis-bar">
          <div class="inst-analysis-field">
            <span class="inst-analysis-label">{{ t('工具') }}</span>
            <BSelectButton
              v-model="selectedSurfaceKey"
              :label="t('分析工具')"
              size="sm"
              :options="profileOptions"
            />
            <span v-if="selectedProfile" class="inst-pill">{{ evidenceLabel(selectedProfile.evidence) }}</span>
          </div>

          <div class="inst-analysis-dir">
            <span class="inst-analysis-label">{{ t('目录') }}</span>
            <BComboBox
              v-model="targetDirectory"
              :label="t('目标目录')"
              hidden-label
              :clearable="false"
              :placeholder="t('选择目录')"
              :empty-label="t('无匹配目录')"
              :options="targetDirectoryOptions"
            />
          </div>

          <BPopover v-model:open="chainOpen" side="bottom" align="end" :width="380" :label="t('生效链与诊断')">
            <template #trigger>
              <button type="button" class="inst-chain-trigger">
                <ShieldCheck class="inst-chain-icon" aria-hidden="true" />
                <span>{{ chain?.documents.length ?? 0 }} {{ t('个生效文件') }}</span>
                <span v-if="scopeDiagnostics.length" class="inst-diag-badge">
                  <CircleAlert aria-hidden="true" />{{ scopeDiagnostics.length }}
                </span>
              </button>
            </template>
            <div class="inst-popover-body">
              <section class="inst-popover-section">
                <div class="inst-popover-heading">{{ t('生效顺序') }}</div>
                <ol v-if="chain?.documents.length" class="inst-chain-list">
                  <li v-for="(item, index) in chain.documents" :key="item.id">
                    <button type="button" class="inst-chain-item" @click="jumpToChainDoc(item)">
                      <span class="inst-chain-index">{{ index + 1 }}</span>
                      <span class="inst-chain-copy">
                        <strong>{{ item.fileName }}</strong>
                        <small :aria-description="item.path">{{ item.scope === 'user' ? t('全局 · ') + globalPathHint(item.path) : (item.relativeDirectory || '.') }}</small>
                      </span>
                    </button>
                  </li>
                </ol>
                <p v-else class="inst-popover-empty">{{ t('该目录下没有命中此工具的生效指令。') }}</p>
                <div v-if="chain?.warnings.length" class="inst-warning-list">
                  <div v-for="w in chain.warnings" :key="w.code" class="inst-warning-row">
                    <AlertTriangle class="inst-warn-icon" aria-hidden="true" />
                    <span>{{ w.message }}</span>
                  </div>
                </div>
              </section>

              <section v-if="scopeDiagnostics.length" class="inst-popover-section inst-popover-divider">
                <div class="inst-popover-heading">{{ t('诊断建议') }}</div>
                <div class="inst-diag-list">
                  <div v-for="diag in scopeDiagnostics" :key="`${diag.code}:${diag.paths[0]}`" class="inst-diag-row">
                    <CircleAlert
                      :class="['inst-diag-icon', diag.severity === 'error' ? 'is-error' : 'is-warn']"
                      aria-hidden="true"
                    />
                    <div class="inst-diag-copy">
                      <div>{{ diag.message }}</div>
                      <small v-if="diag.paths[0]">{{ diag.paths[0] }}</small>
                    </div>
                    <BButton
                      v-if="diag.fixable"
                      size="sm"
                      variant="secondary"
                      @click="chainOpen = false; reviewBridge(diag.paths[0])"
                    >
                      {{ t('桥接') }}
                    </BButton>
                  </div>
                </div>
              </section>
            </div>
          </BPopover>
        </div>

        <!-- Document Content -->
        <div class="inst-body">
          <div v-if="contentLoading" class="inst-empty-state">
            <BSpinner size="sm" :label="t('读取指令内容')" />
          </div>
          <BScrollArea v-else-if="selectedDoc" class="inst-content-scroll" :label="t('指令正文')">
            <div v-if="selectedDoc.imports?.length" class="inst-imports-strip">
              <span class="inst-imports-label">{{ t('引用') }}</span>
              <span
                v-for="refItem in selectedDoc.imports"
                :key="refItem.raw"
                :class="['inst-pill', (!refItem.exists || refItem.escapesRoot) ? 'inst-pill-warn' : '']"
                :aria-description="refItem.escapesRoot ? t('越出允许目录范围') : refItem.exists ? refItem.target : t('目标文件不存在')"
              >
                @{{ refItem.raw }}
              </span>
            </div>
            <pre v-if="rawMode" class="inst-raw-content"><code>{{ content }}</code></pre>
            <div v-else class="inst-markdown-wrap">
              <MarkdownMessage v-if="content.trim()" :text="content" />
              <p v-else class="inst-empty-inline">{{ t('文件为空') }}</p>
            </div>
          </BScrollArea>
          <div v-else class="inst-empty-state illustrated-empty-state">
            <EmptyStateIllustration scene="capabilitiesEmpty" />
            <span>{{ docsForScope(selectedScope).length ? t('选择左侧指令文件查看或编辑') : t('当前范围暂无 AI 指令文件') }}</span>
            <BButton size="sm" variant="secondary" @click="openCreate">
              <Plus aria-hidden="true" />{{ t('新建指令') }}
            </BButton>
          </div>
        </div>
      </template>
    </section>

    <!-- Create Instruction Modal -->
    <BSheet
      v-model:open="createOpen"
      side="auto"
      class="inst-modal inst-create-modal"
      :title="t('新建 AI 指令')"
      :description="projectScope ? selectedScope : t('全局用户指令')"
    >
      <div v-if="projectScope" class="inst-modal-form">
        <div class="inst-field">
          <span class="inst-field-label">{{ t('目标目录') }}</span>
          <BComboBox
            v-model="createDirectory"
            :label="t('目标目录')"
            hidden-label
            :clearable="false"
            :placeholder="t('选择项目目录')"
            :empty-label="t('无匹配目录')"
            :options="targetDirectoryOptions"
          />
        </div>
        <div class="inst-field">
          <span class="inst-field-label">{{ t('指令文件名') }}</span>
          <BSelectButton
            v-model="createFileName"
            :label="t('指令文件名')"
            :options="projectFileNames.map(name => ({ value: name, label: name }))"
          />
        </div>
      </div>
      <div v-else class="inst-modal-form">
        <div v-if="availableGlobalOptions.length" class="inst-field">
          <span class="inst-field-label">{{ t('全局指令位置') }}</span>
          <BSelectButton
            v-model="createGlobalPath"
            :label="t('全局指令位置')"
            :options="availableGlobalOptions"
          />
        </div>
        <p v-else class="inst-popover-empty">{{ t('所有已登记的全局指令文件均已存在。') }}</p>
      </div>
      <template #footer>
        <BButton size="sm" variant="ghost" @click="createOpen = false">{{ t('取消') }}</BButton>
        <BButton
          size="sm"
          variant="primary"
          :disabled="projectScope ? (!createDirectory || !createFileName) : !createGlobalPath"
          @click="submitCreate"
        >
          {{ t('进入编辑') }}
        </BButton>
      </template>
    </BSheet>

    <!-- Plan Confirmation Modal -->
    <BSheet
      :open="plan !== null"
      side="auto"
      class="inst-modal inst-plan-modal"
      :title="planTitle"
      :description="plan?.path ?? ''"
      @update:open="!$event && closePlan()"
    >
      <div v-if="plan" class="inst-plan-body">
        <BScrollArea class="inst-diff-scroll" :label="t('变更差异')" orientation="both">
          <div v-if="planDiffRows.length" class="inst-diff-table">
            <div v-for="(row, index) in planDiffRows" :key="index" class="inst-diff-row" :data-kind="row.kind">
              <span class="inst-diff-ln">{{ row.oldLine ?? '' }}</span>
              <span class="inst-diff-ln">{{ row.newLine ?? '' }}</span>
              <span class="inst-diff-sign">{{ row.kind === 'add' ? '+' : row.kind === 'delete' ? '-' : row.kind === 'skip' ? '…' : ' ' }}</span>
              <span class="inst-diff-text">{{ row.text || ' ' }}</span>
            </div>
          </div>
          <p v-else class="inst-empty-inline">{{ t('内容无变化') }}</p>
        </BScrollArea>

        <section v-if="plan.impacts?.length" class="inst-plan-section">
          <div class="inst-popover-heading">{{ t('影响的工具生效链') }}</div>
          <div class="inst-impact-list">
            <div v-for="impact in plan.impacts" :key="impact.tool" class="inst-impact-item">
              <strong>{{ impact.tool }}</strong>
              <small v-if="impact.chainPaths.length">{{ impact.chainPaths.join(' → ') }}</small>
              <small v-else>{{ t('全局指令变更会影响所有项目') }}</small>
            </div>
          </div>
        </section>

        <div v-if="plan.warnings.length" class="inst-plan-alerts">
          <div v-for="w in plan.warnings" :key="w.code" class="inst-alert inst-alert-warn">
            <AlertTriangle aria-hidden="true" /><span>{{ w.message }}</span>
          </div>
        </div>

        <div v-if="plan.blockers.length" class="inst-plan-alerts">
          <div v-for="b in plan.blockers" :key="b.code" class="inst-alert inst-alert-danger">
            <CircleAlert aria-hidden="true" /><span>{{ b.message }}</span>
          </div>
        </div>
      </div>
      <template #footer>
        <BButton size="sm" variant="ghost" :disabled="applying" @click="closePlan">{{ t('取消') }}</BButton>
        <BButton
          v-if="plan"
          size="sm"
          :variant="plan.intent === 'delete' ? 'danger' : 'primary'"
          :disabled="!plan.canApply || applying"
          @click="applyPlan"
        >
          {{ applying ? t('应用中…') : planActionLabel }}
        </BButton>
      </template>
    </BSheet>

    <BAlertDialog
      v-model:open="discardDialogOpen"
      :title="t('放弃未保存的修改？')"
      :description="t('当前指令内容有未保存的改动，切换后将丢失这些编辑。')"
      :confirm-label="t('放弃修改')"
      :cancel-label="t('继续编辑')"
      danger
      @confirm="confirmDiscard"
      @cancel="cancelDiscard"
    />
  </div>
</template>

<style scoped>
.inst-workbench {
  display: flex;
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
}

.inst-tree {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: none;
  width: 232px;
  min-height: 0;
  border-inline-end: 1px solid var(--au-line);
  background: color-mix(in srgb, var(--au-surface-muted) 35%, transparent);
}

.inst-tree-resize {
  position: absolute;
  inset-block: 0;
  inset-inline-end: -4px;
  width: 8px;
  z-index: 3;
  cursor: col-resize;
  touch-action: none;
  -webkit-app-region: no-drag;
  outline: none;
}

.inst-tree-resize::after {
  content: '';
  position: absolute;
  inset-block: 0;
  inset-inline-start: 4px;
  width: 1px;
  background: transparent;
  pointer-events: none;
}

.inst-tree-resize:is(:hover, :focus-visible, [data-dragging])::after {
  background: var(--au-accent);
}

.inst-tree-resize:focus-visible::after {
  width: 2px;
}

.inst-workbench[data-narrow] .inst-tree {
  width: 100%;
  border-inline-end: 0;
}

.inst-tree-scroll {
  flex: 1;
  min-height: 0;
}

.inst-tree-scroll :deep(.au-scroll-area-content) {
  padding: 8px 6px 18px;
}

.inst-tree-loading {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 14px 10px;
  color: var(--au-text-secondary);
  font-size: 13px;
}

.inst-scope-list {
  display: grid;
  gap: 4px;
}

.inst-scope-group {
  display: grid;
  gap: 2px;
}

.inst-scope-row {
  display: flex;
  align-items: center;
  border-radius: var(--au-radius-small);
}

.inst-scope-row:hover {
  background: var(--au-surface-muted);
}

.inst-scope-row[data-active] {
  background: var(--au-selection-surface);
}

.inst-scope-chevron {
  display: inline-grid;
  place-items: center;
  flex: none;
  width: 22px;
  height: 28px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--au-text-secondary);
  cursor: pointer;
}

.inst-scope-chevron :deep(svg) {
  width: 13px;
  height: 13px;
}

.inst-scope-btn {
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  gap: 7px;
  height: 28px;
  padding: 0 8px 0 2px;
  border: 0;
  background: transparent;
  color: var(--au-text);
  font: 500 13px/1 var(--au-font);
  text-align: left;
  cursor: pointer;
}

.inst-row-icon {
  flex: none;
  width: 14px;
  height: 14px;
  color: var(--au-text-secondary);
}

.inst-scope-row[data-active] .inst-row-icon {
  color: var(--au-accent-text, var(--au-accent));
}

.inst-row-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inst-row-count {
  flex: none;
  color: var(--au-text-secondary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.inst-doc-list {
  display: grid;
  gap: 1px;
  margin-inline-start: 14px;
  padding-inline-start: 8px;
  border-inline-start: 1px solid var(--au-line);
}

.inst-doc-btn {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  min-width: 0;
  padding: 5px 8px;
  border: 0;
  border-radius: var(--au-radius-small);
  background: transparent;
  color: var(--au-text);
  font: 400 13px/1.25 var(--au-font);
  text-align: left;
  cursor: pointer;
}

.inst-doc-btn:hover {
  background: var(--au-surface-muted);
}

.inst-doc-btn[data-active] {
  background: var(--au-selection-surface);
  font-weight: 500;
}

.inst-doc-btn[data-active] .inst-row-icon {
  color: var(--au-accent-text, var(--au-accent));
}

.inst-doc-text {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  gap: 1px;
}

.inst-doc-name,
.inst-doc-sub {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inst-doc-sub {
  font-size: 11px;
  color: var(--au-text-secondary);
}

.inst-doc-flags {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
}

.inst-flag-muted,
.inst-flag-warn {
  width: 13px;
  height: 13px;
}

.inst-flag-muted {
  color: var(--au-text-secondary);
}

.inst-flag-warn {
  color: var(--au-warning-text, #d97706);
}

.inst-doc-empty {
  padding: 6px 8px;
  font-size: 12px;
  color: var(--au-text-secondary);
}

.inst-main {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
}

.inst-undo-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 14px;
  border-block-end: 1px solid var(--au-line);
  background: color-mix(in srgb, var(--au-success-text) 8%, var(--au-surface));
  font-size: 13px;
}

.inst-undo-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.inst-error-bar {
  margin: 0;
  padding: 8px 14px;
  border-block-end: 1px solid color-mix(in srgb, var(--au-danger) 30%, var(--au-line));
  background: color-mix(in srgb, var(--au-danger) 8%, var(--au-surface));
  color: var(--au-danger);
  font-size: 13px;
}

.inst-doc-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 10px 14px;
  border-block-end: 1px solid var(--au-line);
  background: var(--au-surface);
}

.inst-doc-title-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
}

.inst-doc-title-copy {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 2px;
}

.inst-doc-title-copy strong {
  font-size: 14px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inst-doc-title-copy small {
  font-size: 12px;
  color: var(--au-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inst-doc-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.inst-delete-btn:hover:not(:disabled) {
  color: var(--au-danger);
}

.inst-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 8px;
  border: 1px solid var(--au-line);
  border-radius: 999px;
  background: var(--au-surface-muted);
  color: var(--au-text-secondary);
  font-size: 12px;
  line-height: 1;
  white-space: nowrap;
}

.inst-pill-interactive {
  cursor: pointer;
  color: var(--au-text);
}

.inst-pill-interactive:hover {
  border-color: var(--au-line-strong, var(--au-line));
  background: var(--au-selection-surface);
}

.inst-pill-agent-icon {
  --au-icon-size: 13px;
  width: 13px;
  height: 13px;
  flex: none;
}

.inst-pill-icon {
  width: 12px;
  height: 12px;
}

.inst-pill-accent {
  border-color: color-mix(in srgb, var(--au-accent) 32%, transparent);
  background: color-mix(in srgb, var(--au-accent) 12%, transparent);
  color: var(--au-accent-text, var(--au-accent));
}

.inst-pill-success {
  border-color: color-mix(in srgb, var(--au-success-text) 32%, transparent);
  background: color-mix(in srgb, var(--au-success-text) 12%, transparent);
  color: var(--au-success-text);
}

.inst-pill-warn {
  border-color: color-mix(in srgb, #d97706 36%, transparent);
  background: color-mix(in srgb, #d97706 12%, transparent);
  color: #b45309;
}

:global([data-theme='dark']) .inst-pill-warn {
  color: #fbbf24;
}

.inst-pill-danger {
  border-color: color-mix(in srgb, var(--au-danger) 36%, transparent);
  background: color-mix(in srgb, var(--au-danger) 12%, transparent);
  color: var(--au-danger);
}

.inst-analysis-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  padding: 8px 14px;
  border-block-end: 1px solid var(--au-line);
  background: color-mix(in srgb, var(--au-surface-muted) 25%, var(--au-surface));
}

.inst-analysis-field {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}

.inst-analysis-dir {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 180px;
}

.inst-analysis-dir :deep(.au-combobox) {
  flex: 1;
  min-width: 0;
}

.inst-analysis-label {
  flex: none;
  font-size: 12px;
  color: var(--au-text-secondary);
}

.inst-chain-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-small);
  background: var(--au-surface);
  color: var(--au-text);
  font: 500 12px/1 var(--au-font);
  white-space: nowrap;
  cursor: pointer;
}

.inst-chain-trigger:hover {
  background: var(--au-surface-muted);
}

.inst-chain-icon {
  width: 14px;
  height: 14px;
  color: var(--au-accent-text, var(--au-accent));
}

.inst-diag-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: #d97706;
  font-variant-numeric: tabular-nums;
}

.inst-diag-badge :deep(svg) {
  width: 13px;
  height: 13px;
}

.inst-body {
  display: flex;
  flex: 1;
  min-height: 0;
  min-width: 0;
}

.inst-content-scroll {
  flex: 1;
  min-height: 0;
}

.inst-content-scroll :deep(.au-scroll-area-content) {
  padding: 16px 20px 28px;
}

.inst-imports-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-block-end: 14px;
  padding-block-end: 10px;
  border-block-end: 1px solid var(--au-line);
}

.inst-imports-label {
  font-size: 12px;
  color: var(--au-text-secondary);
}

.inst-markdown-wrap {
  max-width: 78ch;
  font-size: 14px;
  line-height: 1.65;
}

.inst-raw-content {
  margin: 0;
  font: 12.5px/1.65 var(--au-font-mono);
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--au-text);
}

.inst-editor-host {
  display: flex;
  flex: 1;
  min-height: 0;
  min-width: 0;
}

.inst-editor-host > :deep(*) {
  flex: 1;
  min-height: 0;
}

.inst-empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex: 1;
  gap: 10px;
  padding: 32px 16px;
  color: var(--au-text-secondary);
  font-size: 13px;
  text-align: center;
}

.inst-empty-icon {
  width: 28px;
  height: 28px;
  opacity: 0.45;
}

.inst-empty-inline {
  margin: 0;
  color: var(--au-text-secondary);
  font-size: 13px;
}

/* Popover contents */
.inst-bindings-popover {
  display: grid;
  gap: 8px;
  padding: 2px;
}

.inst-popover-heading {
  font-size: 12px;
  font-weight: 600;
  color: var(--au-text-secondary);
}

.inst-bindings-list {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.inst-binding-item {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
}

.inst-binding-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inst-binding-role {
  flex: none;
  font-size: 11.5px;
  color: var(--au-text-secondary);
}

.inst-popover-scroll {
  max-height: min(62vh, 460px);
}

.inst-popover-body {
  display: grid;
  gap: 14px;
  padding: 2px 4px;
}

.inst-popover-section {
  display: grid;
  gap: 8px;
}

.inst-popover-divider {
  padding-block-start: 12px;
  border-block-start: 1px solid var(--au-line);
}

.inst-popover-empty {
  margin: 0;
  font-size: 12.5px;
  color: var(--au-text-secondary);
}

.inst-chain-list {
  display: grid;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.inst-chain-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 6px 8px;
  border: 0;
  border-radius: var(--au-radius-small);
  background: transparent;
  color: var(--au-text);
  text-align: left;
  cursor: pointer;
}

.inst-chain-item:hover {
  background: var(--au-surface-muted);
}

.inst-chain-index {
  display: inline-grid;
  place-items: center;
  flex: none;
  width: 20px;
  height: 20px;
  border-radius: var(--au-radius-small);
  background: var(--au-surface-muted);
  color: var(--au-text-secondary);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.inst-chain-copy {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 1px;
}

.inst-chain-copy strong {
  font-size: 13px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inst-chain-copy small {
  font-size: 11.5px;
  color: var(--au-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inst-warning-list,
.inst-diag-list {
  display: grid;
  gap: 8px;
}

.inst-warning-row,
.inst-diag-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 12px;
  line-height: 1.45;
}

.inst-warn-icon,
.inst-diag-icon {
  flex: none;
  width: 14px;
  height: 14px;
  margin-block-start: 2px;
}

.inst-warn-icon,
.inst-diag-icon.is-warn {
  color: #d97706;
}

.inst-diag-icon.is-error {
  color: var(--au-danger);
}

.inst-diag-copy {
  display: grid;
  flex: 1;
  min-width: 0;
  gap: 2px;
}

.inst-diag-copy small {
  color: var(--au-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Modal form & Plan dialog */
.inst-modal-form {
  display: grid;
  gap: 14px;
  padding-block: 4px 12px;
}

.inst-field {
  display: grid;
  gap: 6px;
}

.inst-field-label {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--au-text-secondary);
}

.inst-modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-block-start: 12px;
  border-block-start: 1px solid var(--au-line);
}

.inst-plan-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}

.inst-diff-scroll {
  max-height: min(48vh, 400px);
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-small);
  background: var(--au-surface);
}

.inst-diff-table {
  display: grid;
  min-width: 100%;
  width: max-content;
  padding-block: 6px;
  font: 12px/1.6 var(--au-font-mono);
}

.inst-diff-row {
  display: grid;
  grid-template-columns: 38px 38px 18px minmax(0, 1fr);
  padding-inline: 8px;
  white-space: pre;
}

.inst-diff-row[data-kind='add'] {
  background: color-mix(in srgb, var(--au-success-text) 10%, transparent);
  color: var(--au-success-text);
}

.inst-diff-row[data-kind='delete'] {
  background: color-mix(in srgb, var(--au-danger) 10%, transparent);
  color: var(--au-danger);
}

.inst-diff-row[data-kind='skip'] {
  background: var(--au-surface-muted);
  color: var(--au-text-secondary);
}

.inst-diff-ln {
  padding-inline-end: 8px;
  text-align: right;
  color: var(--au-text-secondary);
  user-select: none;
  font-variant-numeric: tabular-nums;
}

.inst-diff-sign {
  text-align: center;
  user-select: none;
}

.inst-plan-section {
  display: grid;
  gap: 6px;
}

.inst-impact-list {
  display: grid;
  gap: 6px;
  padding: 8px 10px;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-small);
  background: var(--au-surface-muted);
}

.inst-impact-item {
  display: grid;
  gap: 2px;
  font-size: 12.5px;
}

.inst-impact-item small {
  color: var(--au-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inst-plan-alerts {
  display: grid;
  gap: 6px;
}

.inst-alert {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-small);
  font-size: 12.5px;
  line-height: 1.45;
}

.inst-alert :deep(svg) {
  flex: none;
  width: 15px;
  height: 15px;
  margin-block-start: 2px;
}

.inst-alert-warn {
  border-color: color-mix(in srgb, #d97706 35%, transparent);
  background: color-mix(in srgb, #d97706 8%, transparent);
  color: #b45309;
}

:global([data-theme='dark']) .inst-alert-warn {
  color: #fbbf24;
}

.inst-alert-danger {
  border-color: color-mix(in srgb, var(--au-danger) 35%, transparent);
  background: color-mix(in srgb, var(--au-danger) 8%, transparent);
  color: var(--au-danger);
}
</style>

<style>
.au-sheet.inst-modal[data-layout='desktop'][data-side='auto'] {
  height: auto;
  max-height: min(84dvh, 720px);
}

.au-sheet.inst-create-modal[data-layout='desktop'][data-side='auto'] {
  width: min(460px, calc(100vw - 48px));
}

.au-sheet.inst-plan-modal[data-layout='desktop'][data-side='auto'] {
  width: min(740px, calc(100vw - 48px));
}

.inst-modal .au-sheet-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
