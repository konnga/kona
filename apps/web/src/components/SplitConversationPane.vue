<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import ActionButton from './ActionButton.vue'
import AgentIcon from './AgentIcon.vue'
import ModelPicker from './ModelPicker.vue'
import ComposerActionHints from './ComposerActionHints.vue'
import ComposerAttachments from './ComposerAttachments.vue'
import ConversationItem from './ConversationItem.vue'
import ConversationTimeline from './ConversationTimeline.vue'
import EmptyStateIllustration from './EmptyStateIllustration.vue'
import NativeCurrentWork from './NativeCurrentWork.vue'
import RuntimeTurnStatus from './RuntimeTurnStatus.vue'
import ScrollToBottomButton from './ScrollToBottomButton.vue'
import SessionStatusBar from './SessionStatusBar.vue'
import WorkspaceToggle from './WorkspaceToggle.vue'
import { computed, inject, nextTick, onMounted, onUnmounted, ref, shallowReactive, shallowRef, watch } from 'vue'
import { openBrowserKey } from '../browser-context'
import { AgentComposer, BButton, BScrollArea, BSelectButton, BSpinner } from '@buddy-ui/vue'
import { Columns2, Folder, Globe, Maximize2, Minimize2, RefreshCw, X } from '@lucide/vue'
import type { AgentId, AgentInfo, Attachment, ChatItem, PermissionAnswer, SessionDetail, SessionState, Snapshot } from '@kona/shared/protocol'
import { SESSION_MODEL_AGENTS, type CodexModelSelection } from '@kona/shared/agent-models'
import type { RuntimeStatus } from '@kona/shared/runtime'
import { NATIVE_HISTORY_AGENTS } from '@kona/shared/native-history'
import { SCRATCH_PROJECT_ID, isScratchProject } from '@kona/shared/workspace'
import type { ConversationWorkspace } from '../conversation-workspace'
import { emptyNativeTranscript, NativeTranscript } from '../native-transcript'
import { sessionStatusReadable } from '../session-status-read'
import { forgetAttachmentPreview, importComposerAttachments, useComposerMediaDrop } from '../composer-attachments'
import { getSessionExecutionMode } from '../session-execution-mode'

const props = defineProps<{
  paneId: string
  sessionId: string
  initialProjectId?: string | undefined
  snapshot: Snapshot
  selectableAgents: AgentInfo[]
  connected: boolean
  runtime: RuntimeStatus
  focused: boolean
  zoomed: boolean
  canSplit: boolean
  workspaceOpen: boolean
  active: boolean
}>()

const openBrowser = inject(openBrowserKey, undefined)
const emit = defineEmits<{
  focus: []
  close: []
  split: []
  toggleZoom: []
  openWorkspace: [view?: string]
  openProviders: []
  openSetup: [agentId: AgentId]
  openFile: [path: string, line?: number]
  openChanges: [path?: string]
  sessionCreated: [sessionId: string]
  itemsChange: [items: ChatItem[]]
  changed: []
}>()

const states = liveI18n(() => ({ idle: '', starting: t('启动中'), running: t('正在执行'), awaiting: t('等待确认'), stopping: t('正在停止'), error: t('运行失败') }))

const detail = shallowRef<SessionDetail | null>(null)
const transcript = shallowReactive(emptyNativeTranscript())
const native = new NativeTranscript(transcript, {
  nativeHistory: input => {
    if (!window.desktop) throw new Error(t('后台未连接。'))
    return window.desktop.nativeHistory(input)
  },
})

const draft = ref('')
const attachments = ref<Attachment[]>([])
const localProjectId = ref(isScratchProject(props.initialProjectId) ? '' : (props.initialProjectId || ''))
const localProjectModel = computed({
  get: () => localProjectId.value || SCRATCH_PROJECT_ID,
  set: (value: string) => { localProjectId.value = isScratchProject(value) ? '' : value },
})
const localProjectOptions = computed(() => [
  { value: SCRATCH_PROJECT_ID, label: t('不在项目中工作') },
  ...props.snapshot.projects.map(project => ({ value: project.id, label: project.name })),
])
const localAgentId = ref<AgentId>(props.selectableAgents[0]?.id ?? 'claude')
const localModelSelection = ref<CodexModelSelection | null>(null)
function selectLocalAgentModel(nextAgentId: AgentId, nextSelection: CodexModelSelection | null) {
  localAgentId.value = nextAgentId
  localModelSelection.value = nextSelection
}
watch(localProjectId, () => { localModelSelection.value = null })
const loading = ref(false)
const sending = ref(false)
const attaching = ref(false)
const takingOver = ref(false)
const error = ref('')
const followOutput = ref(true)
const awayFromBottom = ref(false)
function syncAwayFromBottom(viewport?: HTMLElement | null) {
  awayFromBottom.value = !!viewport && !followOutput.value && (viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight >= 120)
}

const scroll = ref<InstanceType<typeof BScrollArea>>()
const composer = ref<InstanceType<typeof AgentComposer>>()

watch(() => props.snapshot.projects, projects => {
  if (localProjectId.value && !projects.some(project => project.id === localProjectId.value)) {
    localProjectId.value = projects[0]?.id ?? ''
  }
}, { immediate: true })

watch(() => props.selectableAgents, list => {
  if (!props.sessionId && list.length && !list.some(agent => agent.id === localAgentId.value)) {
    localAgentId.value = list[0]!.id
  }
}, { immediate: true })

const session = computed(() => detail.value?.session ?? props.snapshot.sessions.find(item => item.id === props.sessionId) ?? null)
const activeProject = computed(() => {
  const id = session.value?.projectId ?? localProjectId.value
  return props.snapshot.projects.find(project => project.id === id)
})
const activeAgent = computed(() => {
  const id = session.value?.agentId ?? localAgentId.value
  return props.snapshot.agents.find(agent => agent.id === id)
})
const running = computed(() => session.value ? ['starting', 'running', 'awaiting', 'stopping'].includes(session.value.state) : false)
const externalRunning = computed(() => Boolean(
  detail.value?.nativeTurnControl
  || (transcript.source === 'native' && (transcript.nativeActive || transcript.activity?.state === 'running')),
))
const nativeTurnControl = computed(() => detail.value?.nativeTurnControl)
const nativeTakeoverTurnId = computed(() => (
  transcript.source === 'native' && props.runtime.state === 'connected' && props.connected && !nativeTurnControl.value
    ? transcript.thread?.controllableTurnId
    : undefined
))
const nativeHistoryAvailable = computed(() => NATIVE_HISTORY_AGENTS.includes((session.value?.agentId ?? localAgentId.value)))
const liveCodexTurn = computed(() => {
  if (session.value?.agentId !== 'codex' && session.value?.agentId !== 'claude' && session.value?.agentId !== 'zcode') return undefined
  if (detail.value?.nativeTurnControl?.turnId) return detail.value.nativeTurnControl.turnId
  if (transcript.source === 'native' && transcript.activity?.state === 'running') return transcript.activity.turnId ?? undefined
  return undefined
})

const displayedItems = computed<ChatItem[]>(() => {
  if (transcript.source === 'native') return transcript.items
  return detail.value?.items ?? []
})

watch(displayedItems, items => {
  emit('itemsChange', items)
  if (followOutput.value) {
    void nextTick(() => scrollToBottom())
  }
}, { immediate: true })

const runtimeRequests = computed(() => {
  if (transcript.source !== 'native' || !detail.value) return []
  return detail.value.items.filter(item => item.kind === 'approval' && item.state === 'running')
})

const showNativeCurrentWork = computed(() => {
  if (transcript.source !== 'native' || nativeTurnControl.value) return false
  const active = !!transcript.activity && ['running', 'unconfirmed'].includes(transcript.activity.state)
  const hasQuestions = !!transcript.currentWork?.questions.some(item => item.questionSet?.resolution === 'unconfirmed')
  const hasSubagents = !!transcript.currentWork?.subagents?.length
  return active || hasQuestions || hasSubagents
})

const conversationWorkspace = computed<ConversationWorkspace | undefined>(() => {
  const current = session.value
  if (!current) return undefined
  return {
    sessionId: current.id,
    cwd: current.cwd,
    openFile: file => {
      emit('focus')
      emit('openFile', file.path, file.line)
    },
    openChanges: path => {
      emit('focus')
      emit('openChanges', path)
    },
  }
})

const canCompose = computed(() => Boolean(
  props.connected
  && props.runtime.state === 'connected'
  && !running.value
  && !sending.value
  && !attaching.value
  && !externalRunning.value
  && (session.value || activeAgent.value?.supported),
))

const latestRun = computed(() => session.value ? props.snapshot.latestRuns?.find(run => run.sessionId === session.value!.id) : undefined)
const runtimeTurnState = computed<SessionState | null>(() => {
  if (showNativeCurrentWork.value) return null
  if (nativeTurnControl.value) return nativeTurnControl.value.stopping ? 'stopping' : 'running'
  const state = session.value?.state
  return state === 'starting' || state === 'running' || state === 'stopping' ? state : null
})
const runtimeTurnStartedAt = computed(() => {
  if (nativeTurnControl.value) return transcript.activity?.startedAt ?? null
  const run = latestRun.value
  return run && !run.endedAt ? run.startedAt : null
})
const refreshing = computed(() => loading.value || transcript.loading || transcript.waitingForRuntime)

let disposed = false
let revision = 0
let refreshTimer: ReturnType<typeof setTimeout> | undefined
let unsubscribe: (() => void) | undefined
let contentObserver: ResizeObserver | undefined
let previousHeight = 0
let previousTop = 0
let jumpingToBottom = false
let jumpTimer: ReturnType<typeof setTimeout> | undefined
function endJumpToBottom() {
  jumpingToBottom = false
  if (jumpTimer !== undefined) { clearTimeout(jumpTimer); jumpTimer = undefined }
}

function scrollToBottom() {
  endJumpToBottom()
  const viewport = scroll.value?.viewport
  if (!viewport) return
  scroll.value?.scrollTo({ top: viewport.scrollHeight })
  previousHeight = viewport.scrollHeight
  previousTop = viewport.scrollTop
  awayFromBottom.value = false
}

function jumpToBottom() {
  endJumpToBottom()
  followOutput.value = true
  awayFromBottom.value = false
  const viewport = scroll.value?.viewport
  if (!viewport) return
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  const gap = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight
  if (!reduced && gap >= 120) {
    jumpingToBottom = true
    jumpTimer = setTimeout(endJumpToBottom, 1200)
  }
  scroll.value?.scrollTo({ top: viewport.scrollHeight, behavior: reduced ? 'auto' : 'smooth' })
  previousHeight = viewport.scrollHeight
  previousTop = viewport.scrollTop
}

function followToBottom() {
  followOutput.value = true
  scrollToBottom()
  void nextTick(() => {
    if (followOutput.value) scrollToBottom()
  })
}

watch(() => scroll.value?.viewport, viewport => {
  contentObserver?.disconnect()
  if (!viewport || typeof ResizeObserver === 'undefined') return
  const scrollContent = viewport.querySelector<HTMLElement>(':scope > .au-scroll-area-content')
  if (!scrollContent) return
  contentObserver = new ResizeObserver(() => {
    if (followOutput.value) scrollToBottom()
    else syncAwayFromBottom(viewport)
  })
  contentObserver.observe(scrollContent)
  contentObserver.observe(viewport)
}, { flush: 'post' })

function onScroll() {
  const viewport = scroll.value?.viewport
  if (!viewport) return
  const grew = viewport.scrollHeight > previousHeight
  const movedUp = viewport.scrollTop < previousTop
  const gap = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight
  if (jumpingToBottom) {
    if (movedUp) {
      endJumpToBottom()
    } else {
      if (gap < 120) endJumpToBottom()
      previousHeight = viewport.scrollHeight
      previousTop = viewport.scrollTop
      followOutput.value = true
      awayFromBottom.value = false
      return
    }
  }
  if (!previousHeight || !grew || movedUp || !followOutput.value) {
    followOutput.value = gap < 120
  }
  previousHeight = viewport.scrollHeight
  previousTop = viewport.scrollTop
  syncAwayFromBottom(viewport)
}

async function loadSession(id: string, selectFresh = false): Promise<void> {
  const current = ++revision
  if (!id || !window.desktop) {
    detail.value = null
    void native.select(null)
    loading.value = false
    return
  }
  if (selectFresh) {
    loading.value = true
    detail.value = null
    void native.select(null)
    followOutput.value = true
    awayFromBottom.value = false
  }
  try {
    const result = await window.desktop.session(id)
    if (disposed || current !== revision || props.sessionId !== id) return
    const detached = detail.value?.nativeTurnControl && !result.nativeTurnControl
    detail.value = result
    if (transcript.sessionId !== id) void native.select(result)
    else native.update(result)
    if (detached) native.catchUp()
  } catch (cause) {
    if (!disposed && current === revision && props.sessionId === id) {
      error.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('暂时无法读取会话。')
    }
  } finally {
    if (!disposed && current === revision) loading.value = false
  }
}

watch(() => props.sessionId, (next, previous) => {
  error.value = ''
  if (next !== previous) {
    attachments.value = []
    void loadSession(next, true)
  }
}, { immediate: true })

const windowVisible = ref(true)
let stopWindowVisibility: (() => void) | undefined, visibilityRevision = 0
watch([() => props.active, () => props.connected, () => props.runtime.state, windowVisible], ([active, connected, state, visible]) => {
  native.setWatching(active && sessionStatusReadable(connected, state) && visible)
  if (state === 'connected' && transcript.waitingForRuntime) native.runtimeReady()
}, { immediate: true })

onMounted(() => {
  if (window.desktop?.onWindowVisibility) {
    stopWindowVisibility = window.desktop.onWindowVisibility(value => {
      visibilityRevision++
      windowVisible.value = value
      if (value && props.active && sessionStatusReadable(props.connected, props.runtime.state)) native.catchUp()
    })
    const revision = visibilityRevision
    void window.desktop.windowVisible().then(value => {
      if (!disposed && revision === visibilityRevision) windowVisible.value = value
    }).catch(() => {})
  }
  unsubscribe = window.desktop?.onChange(notice => {
    if (!props.sessionId) return
    if (notice.reason === 'native-rollout') {
      if (notice.sessionId === props.sessionId) native.rolloutChanged(notice.sessionId)
      return
    }
    if (notice.reason === 'disconnected' || notice.reason === 'runtime-status') return
    if (!refreshTimer) {
      refreshTimer = setTimeout(() => {
        refreshTimer = undefined
        if (!disposed && props.sessionId) void loadSession(props.sessionId, false)
      }, 60)
    }
  })
})

onUnmounted(() => {
  disposed = true
  clearTimeout(refreshTimer)
  contentObserver?.disconnect()
  stopWindowVisibility?.()
  unsubscribe?.()
  native.dispose()
})

async function send(text: string): Promise<void> {
  if ((!text.trim() && !attachments.value.length) || !window.desktop || sending.value || attaching.value || running.value || externalRunning.value) return
  sending.value = true
  error.value = ''
  followToBottom()
  const message = text.trim()
  const files = [...attachments.value]
  try {
    let id = props.sessionId
    const selectedModel = localModelSelection.value
    if (!id) {
      const targetProjectId = localProjectId.value || SCRATCH_PROJECT_ID
      const scratch = isScratchProject(targetProjectId)
      const created = await window.desktop.createSession({
        projectId: targetProjectId,
        agentId: localAgentId.value,
        historyMode: !scratch && nativeHistoryAvailable.value ? 'native' : 'local',
        ...(selectedModel?.model ? { model: selectedModel.model } : {}),
      })
      id = created.id
      localModelSelection.value = null
      detail.value = { session: created, items: [] }
      emit('sessionCreated', id)
    }
    const sessionModelSelection = selectedModel && SESSION_MODEL_AGENTS.includes(localAgentId.value)
      ? { ...selectedModel }
      : undefined
    const mode = getSessionExecutionMode(id, detail.value?.session.executionMode)
    await window.desktop.send(id, message, files.map(file => file.id), undefined, sessionModelSelection, mode)
    native.runAccepted(id)
    if (draft.value.trim() === message) draft.value = ''
    attachments.value = []
    followToBottom()
    emit('changed')
    await loadSession(id, false)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('发送失败。')
  } finally {
    sending.value = false
  }
}

async function stop(): Promise<void> {
  if (!props.sessionId || !window.desktop) return
  try {
    if (nativeTurnControl.value) await window.desktop.stopNativeTurn(props.sessionId, nativeTurnControl.value.turnId)
    else await window.desktop.stop(props.sessionId)
    emit('changed')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('暂时无法停止任务。')
  }
}

async function answer(input: PermissionAnswer): Promise<void> {
  if (!window.desktop) return
  try {
    await window.desktop.answer(input)
    emit('changed')
    if (props.sessionId) await loadSession(props.sessionId, false)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('操作失败。')
  }
}

async function takeOverNativeTurn(turnId: string): Promise<void> {
  if (!props.sessionId || !window.desktop || takingOver.value) return
  takingOver.value = true
  try {
    await window.desktop.takeOverNativeTurn(props.sessionId, turnId)
    emit('changed')
    await loadSession(props.sessionId, false)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('接手失败。')
  } finally {
    takingOver.value = false
  }
}

async function attach(files: File[]): Promise<boolean> {
  if (!files.length || !window.desktop || attaching.value || running.value || sending.value) return false
  attaching.value = true
  error.value = ''
  try {
    await importComposerAttachments(
      files,
      attachments.value,
      input => window.desktop!.importAttachment(input),
      attached => { attachments.value = [...attachments.value, attached] },
    )
    return true
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('添加附件失败。')
    return false
  } finally {
    attaching.value = false
  }
}

function removeAttachment(id: string) {
  attachments.value = attachments.value.filter(file => file.id !== id)
  forgetAttachmentPreview(id)
}

const composerMedia = useComposerMediaDrop({
  disabled: () => !canCompose.value || running.value || sending.value || !!nativeTurnControl.value || !!session.value?.archived,
  existingAttachments: () => attachments.value,
  onAttach: attach,
  onError: message => { error.value = message },
})

function insertPastedAttachmentText(payload: { id: string; text: string }) {
  draft.value = draft.value ? `${draft.value.replace(/\n+$/, '')}\n${payload.text}` : payload.text
  removeAttachment(payload.id)
  void nextTick(() => composer.value?.focus())
}

function appendDraft(text: string) {
  draft.value = draft.value ? `${draft.value}\n\n${text}` : text
}

function focusComposer() {
  composer.value?.focus()
}

function refresh() {
  if (transcript.source === 'native') native.refresh()
  else if (props.sessionId) void loadSession(props.sessionId, false)
}

function focusPending() {
  const target = scroll.value?.viewport?.querySelector<HTMLElement>('.pending-request')
  target?.scrollIntoView({ block: 'nearest' })
  target?.focus({ preventScroll: true })
}

defineExpose({
  appendDraft,
  attachFiles: attach,
  focusComposer,
  refresh,
  getItems: () => displayedItems.value,
  isRefreshing: () => refreshing.value,
})
</script>

<template>
  <div
    class="split-pane conversation-primary"
    :class="{ 'conversation-start': !session && !displayedItems.length }"
    :data-pane-id="paneId"
    :data-focused="focused || undefined"
    :data-file-drop="composerMedia.dragging.value || undefined"
    @mousedown.capture="!(($event.target as Element | null)?.closest('.workspace-toggle')) && emit('focus')"
    @focusin.capture="!(($event.target as Element | null)?.closest('.workspace-toggle')) && emit('focus')"
    @dragenter="composerMedia.onDragEnter"
    @dragover="composerMedia.onDragOver"
    @dragleave="composerMedia.onDragLeave"
    @drop="composerMedia.onDrop"
  >
    <header class="conversation-header split-pane-header">
      <div class="conversation-heading">
        <AgentIcon v-if="session" :agent="session.agentId" class="split-pane-agent-icon" />
        <h1>{{ session?.title ?? t('新会话') }}</h1>
        <span v-if="activeProject" :aria-description="activeProject.path" class="project-name">{{ activeProject.name }}</span>
      </div>
      <BButton v-if="session?.state === 'awaiting'" variant="ghost" size="sm" class="awaiting-action" @click="focusPending">{{ t('等待确认') }}</BButton>
      <span v-else-if="session && session.state !== 'idle'" class="run-status" role="status">
        <BSpinner v-if="running" :label="t('正在运行')" size="sm" />{{ states[session.state] }}
      </span>
      <div class="conversation-header-actions">
        <ActionButton variant="ghost" size="sm" icon-only :label="t('浏览器')" :hint="t('打开浏览器')" side="bottom" @click="emit('focus'); emit('openWorkspace', 'browser')"><Globe aria-hidden="true" /></ActionButton>
        <ActionButton v-if="canSplit" variant="ghost" size="sm" icon-only :label="t('拆分对话面板')" :hint="t('拆分对话面板')" side="bottom" @click="emit('split')"><Columns2 aria-hidden="true" /></ActionButton>
        <WorkspaceToggle :open="focused && workspaceOpen" @toggle="emit('openWorkspace')" />
        <ActionButton variant="ghost" size="sm" icon-only :label="zoomed ? t('还原分屏') : t('最大化分屏')" :hint="zoomed ? t('还原分屏') : t('最大化分屏')" side="bottom" @click="emit('toggleZoom')">
          <Minimize2 v-if="zoomed" aria-hidden="true" /><Maximize2 v-else aria-hidden="true" />
        </ActionButton>
        <ActionButton variant="ghost" size="sm" icon-only :label="t('关闭分屏')" :hint="t('关闭分屏')" side="bottom" @click="emit('close')"><X aria-hidden="true" /></ActionButton>
      </div>
    </header>

    <div v-if="error" class="error-banner" role="alert">
      <span>{{ error }}</span>
      <ActionButton variant="ghost" size="sm" :label="t('关闭错误提示')" @click="error = ''"><X aria-hidden="true" /></ActionButton>
    </div>

    <div class="conversation-body">
      <BScrollArea ref="scroll" :label="t('分屏会话内容')" class="conversation-scroll" :data-welcome="(!displayedItems.length && !loading && !(transcript.source === 'native' && (transcript.loading || transcript.error || transcript.waitingForRuntime))) || undefined" @scroll="onScroll">
        <div v-if="(loading && !displayedItems.length) || (transcript.source === 'native' && transcript.loading)" class="native-transcript-actions">
          <BSpinner :label="t('正在读取会话')" size="sm" />
        </div>
        <div v-if="transcript.source === 'runtime' && !running && session?.nativeId && nativeHistoryAvailable" class="native-transcript-actions">
          <BButton variant="ghost" size="sm" :disabled="transcript.loading" @click="native.showNative()">{{ t('查看原生历史') }}</BButton>
          <BSpinner v-if="transcript.loading" :label="t('正在读取原生历史')" size="sm" />
        </div>
        <div v-if="transcript.error" class="native-transcript-error" role="alert">
          <p>{{ transcript.error }}</p>
          <BButton v-if="transcript.source === 'native'" size="sm" @click="native.showRuntime()">{{ t('查看运行记录') }}</BButton>
          <BButton v-else size="sm" @click="native.showNative()">{{ t('重试读取历史') }}</BButton>
        </div>
        <div v-if="!displayedItems.length && !loading && !(transcript.source === 'native' && (transcript.loading || transcript.error || transcript.waitingForRuntime))" class="welcome split-pane-welcome" :class="{ 'welcome-session': !!session }">
          <template v-if="session">
            <div class="welcome-session-card">
              <div class="welcome-session-emblem">
                <AgentIcon :agent="session.agentId" />
              </div>
              <div class="welcome-session-meta">
                <span>{{ activeAgent?.name ?? session.agentId }}</span>
                <code v-if="session.nativeLinked && session.nativeId" class="welcome-session-id">{{ session.nativeId.slice(0, 8) }}</code>
              </div>
              <h2>{{ session.nativeLinked ? (transcript.source === 'native' ? t('暂无可显示的原生消息') : t('继续原会话')) : t('开始当前对话') }}</h2>
              <p>
                {{
                  session.nativeLinked
                    ? (transcript.source === 'native'
                        ? t('可直接发送消息继续上下文，或重新读取原生记录。')
                        : t('继续使用 {0} 的原生上下文。', { 0: activeAgent?.name ?? session.agentId }))
                    : t('在下方输入目标即可开始本次会话。')
                }}
              </p>
              <div v-if="session.nativeLinked" class="welcome-session-actions">
                <BButton v-if="transcript.source === 'native' && nativeHistoryAvailable" size="sm" variant="secondary" :disabled="transcript.loading" @click="native.refresh()">
                  <RefreshCw aria-hidden="true" />{{ t('重新读取') }}
                </BButton>
                <BButton v-else-if="transcript.source !== 'native' && nativeHistoryAvailable" size="sm" variant="secondary" :disabled="transcript.loading" @click="native.showNative()">
                  {{ t('查看原生历史') }}
                </BButton>
                <BButton v-if="transcript.source === 'native' && detail?.items?.length" size="sm" variant="ghost" @click="native.showRuntime()">
                  {{ t('查看运行记录') }}
                </BButton>
              </div>
            </div>
          </template>
          <template v-else>
            <EmptyStateIllustration scene="newConversation" />
            <h2>{{ t('在此分屏开始新会话') }}</h2>
            <p class="muted">{{ t('直接输入任务，或在左侧点击任意会话加载到此分屏') }}</p>
          </template>
        </div>
        <div v-if="displayedItems.length" class="transcript">
          <ConversationTimeline
            :following="followOutput"
            :agent-id="session?.agentId"
            :live-turn-id="liveCodexTurn"
            :native-context="session?.nativeId ? { projectId: session.projectId, agentId: session.agentId, nativeId: session.nativeId, sessionId: session.id } : undefined"
            :workspace="conversationWorkspace"
            :items="displayedItems"
            :scope="`${paneId}:${sessionId}`"
            @answer="answer"
            @reference="appendDraft"
          />
        </div>
        <div v-if="showNativeCurrentWork" class="transcript transcript-current-work">
          <NativeCurrentWork
            :work="transcript.currentWork"
            :activity="transcript.activity"
            :items="displayedItems"
            :agent-name="activeAgent?.name"
            :native-context="session?.nativeId ? { projectId: session.projectId, agentId: session.agentId, nativeId: session.nativeId, sessionId: session.id } : undefined"
            :workspace="conversationWorkspace"
          />
        </div>
        <div v-else-if="runtimeTurnState" class="transcript transcript-current-work">
          <RuntimeTurnStatus
            :key="sessionId"
            :state="runtimeTurnState"
            :items="displayedItems"
            :agent-name="activeAgent?.name"
            :started-at="runtimeTurnStartedAt"
          />
        </div>
        <div v-if="runtimeRequests.length" class="transcript">
          <section v-for="item in runtimeRequests" :key="item.id" class="pending-request" :data-pending-item="item.id" :data-request-id="item.requestId" :aria-label="t('待处理请求')" tabindex="-1">
            <ConversationItem :item="item" @answer="answer" />
          </section>
        </div>
      </BScrollArea>
      <ScrollToBottomButton :visible="awayFromBottom && displayedItems.length > 0" @click="jumpToBottom" />
    </div>

    <footer class="composer-area">
      <div class="composer-container">
        <SessionStatusBar
          v-if="session || activeProject"
          :native-activity="transcript.source === 'native' ? transcript.activity : null"
          :session="session"
          :project="activeProject ?? null"
          :sessions="snapshot.sessions"
          :agent="activeAgent"
          :available="sessionStatusReadable(connected, runtime.state)"
          :runtime="runtime"
          :active="active"
          :latest-run="latestRun"
          @changes="emit('focus'); emit('openWorkspace', 'commit')"
        />
        <div v-if="session?.archived" class="archived-message">{{ t('已归档') }}</div>
        <ComposerActionHints v-else>
          <div class="composer-drop-shell" :data-dragging="composerMedia.dragging.value || undefined">
            <div v-if="composerMedia.dragging.value" class="composer-drop-overlay" aria-hidden="true">{{ t('松开以添加附件') }}</div>
          <AgentComposer
            ref="composer"
            v-model="draft"
            :attachments="attachments"
            editable-while-busy
            rich-text
            clearable
            :busy="running || !!nativeTurnControl"
            :disabled="(nativeTurnControl ? !sessionStatusReadable(connected, runtime.state) || nativeTurnControl.stopping : !canCompose) || sending"
            v-bind="nativeTurnControl ? { stopLabel: nativeTurnControl.stopping ? t('正在停止本轮') : t('停止本轮') } : {}"
            :placeholder="attaching ? t('正在添加附件…') : t('描述你的任务…')"
            @paste="composerMedia.onPaste"
            @link-click="href => openBrowser?.(href)"
            @send="send"
            @stop="stop"
            @attach="attach"
            @remove-attachment="removeAttachment"
          >
            <template #attachments>
              <ComposerAttachments
                :attachments="attachments"
                :disabled="running || sending || !!nativeTurnControl || !canCompose"
                @remove="removeAttachment"
                @insert-text="insertPastedAttachmentText"
              />
            </template>
            <template #tools>
              <template v-if="!session">
                <ModelPicker
                  v-model="localModelSelection"
                  :agent-id="localAgentId"
                  :agent-name="activeAgent?.name"
                  :agents="selectableAgents"
                  :project-id="localProjectId || SCRATCH_PROJECT_ID"
                  :selected-profile-id="activeAgent?.selectedProfile?.id"
                  :selected-profile-name="activeAgent?.selectedProfile?.name"
                  :disabled="sending || !selectableAgents.length"
                  :catalog-disabled="!connected || runtime.state !== 'connected' || sending || running || externalRunning || !!nativeTurnControl"
                  align="start"
                  @select-agent-model="selectLocalAgentModel"
                  @profile-changed="emit('changed')"
                  @open-providers="emit('openProviders')"
                  @open-setup="emit('openSetup', $event)"
                />
                <span v-if="snapshot.projects.length" class="composer-project-control">
                  <button
                    v-if="localProjectId"
                    type="button"
                    class="composer-project-clear"
                    :aria-label="t('不在项目中工作')"
                    :data-composer-hint="t('不在项目中工作')"
                    :disabled="sending"
                    @click="localProjectId = ''"
                  >
                    <X aria-hidden="true" />
                  </button>
                  <BSelectButton
                    v-model="localProjectModel"
                    :label="t('项目')"
                    :placeholder="t('选择项目')"
                    variant="ghost"
                    size="sm"
                    :class="{ 'composer-project-scratch': !localProjectId }"
                    :options="localProjectOptions"
                    :disabled="sending"
                  >
                    <template #value="{ option }">
                      <Folder v-if="!localProjectId" class="composer-project-icon" aria-hidden="true" />
                      <span>{{ localProjectId ? option?.label : t('选择项目') }}</span>
                    </template>
                  </BSelectButton>
                </span>
              </template>
              <BButton
                v-if="nativeTakeoverTurnId"
                size="sm"
                :disabled="takingOver"
                @click="takeOverNativeTurn(nativeTakeoverTurnId)"
              >
                {{ takingOver ? t('正在接手…') : t('接手当前轮次') }}
              </BButton>
              <div v-else-if="session" class="composer-agent">
                <span class="composer-agent-pill" :aria-description="[activeAgent?.name, session.profileName, session.model].filter(Boolean).join(' · ')">
                  <AgentIcon v-if="activeAgent" :agent="activeAgent.id" />
                  <span class="composer-agent-label">
                    {{ activeAgent?.name }}<span v-if="session.profileName"> · {{ session.profileName }}</span><span v-if="session.model" class="composer-model"> · {{ session.model }}</span>
                  </span>
                </span>
              </div>
            </template>
          </AgentComposer>
          </div>
        </ComposerActionHints>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.split-pane {
  position: relative;
  min-width: 0;
  min-height: 0;
  height: 100%;
  --conversation-content-width: 100%;
  --conversation-inset: 18px;
}

.split-pane-agent-icon {
  --au-icon-size: 16px;
  width: 16px;
  height: 16px;
  flex: none;
}

.split-pane-welcome {
  min-height: 180px;
}

.split-pane-welcome .muted {
  margin: 6px 0 0;
  font-size: 13px;
  color: var(--au-text-secondary);
}
</style>
