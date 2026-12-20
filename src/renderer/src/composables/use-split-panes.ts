import { computed, nextTick, onUnmounted, ref, shallowReactive, watch } from 'vue'
import type { Ref } from 'vue'
import type { ChatItem, Project, Session, Snapshot } from '../../../shared/protocol'
import type SplitConversationPane from '../components/SplitConversationPane.vue'
import { t } from '../i18n'
import { resolveSessionDropTarget, type SessionDropTarget } from '../session-drag'
import {
  clampOverlayWorkspaceWidth,
  DEFAULT_OVERLAY_WORKSPACE_PERCENT,
  MAX_SPLIT_PANES,
  normalizeSplitWeights,
  readOverlayWorkspaceWidth,
  readPersistedSplitState,
  resizeSplitWeights,
  saveOverlayWorkspaceWidth,
  savePersistedSplitState,
  type SplitPaneEntry,
} from '../split-panes'

/** Application state the split panes read from and hand control back to. */
export interface SplitPanesHost {
  /** Primary conversation: active session, its project and the workspace snapshot. */
  activeId: Ref<string>
  projectId: Ref<string>
  readonly activeProject: Project | undefined
  session: Ref<Session | null>
  snapshot: Ref<Snapshot>
  /** Narrow layout disables multi-column panes. */
  compact: Ref<boolean>
  /** Conversation column hosting the panes; bounds the overlay drawer and the drop targets. */
  conversationRoot: Ref<HTMLElement | undefined>
  /** Transcript and loading state of the primary conversation (must be a reactive object). */
  readonly displayedItems: ChatItem[]
  loading: Ref<boolean>
  transcript: { loading: boolean; waitingForRuntime: boolean }
  /** Right-side workspace drawer. */
  workspaceOpen: Ref<boolean>
  /** Sheets and drawers that yield when a pane takes over a session. */
  overlaysOpen(): boolean
  closeOverlays(): void
  collapseWorkspace(): void
  /** Activates a session in the primary conversation. */
  select(id: string): Promise<unknown>
  refresh(): unknown
}

/**
 * Multi-column split panes and the right-side workspace overlay drawer: pane
 * add / remove / focus, weight and layout persistence, and the session the
 * workspace follows.
 */
export function useSplitPanes(host: SplitPanesHost) {
  const secondaryPanes = ref<SplitPaneEntry[]>([])
  const focusedPaneId = ref<string>('primary')
  const zoomedPaneId = ref<string | null>(null)
  const paneWeights = ref<number[]>([100])
  const paneItemsMap = shallowReactive<Record<string, ChatItem[]>>({})
  const splitPaneRefs = new Map<string, InstanceType<typeof SplitConversationPane>>()
  const overlayWorkspaceWidth = ref<number | null>(readOverlayWorkspaceWidth())
  const panesContainer = ref<HTMLElement>()
  let restoredSplitPanes = false
  let cancelResize: (() => void) | null = null
  onUnmounted(() => cancelResize?.())

  const isMultiPane = computed(() => secondaryPanes.value.length > 0 && !host.compact.value)
  const workspaceOverlayMode = computed(() => isMultiPane.value)
  const canAddSplitPane = computed(() => !host.compact.value && secondaryPanes.value.length + 1 < MAX_SPLIT_PANES)
  const openSessionIds = computed(() => [host.activeId.value, ...secondaryPanes.value.map(pane => pane.sessionId)].filter(Boolean))
  const focusedSecondaryPane = computed(() => secondaryPanes.value.find(pane => pane.id === focusedPaneId.value) ?? null)
  const focusedSessionId = computed(() => focusedSecondaryPane.value ? focusedSecondaryPane.value.sessionId : host.activeId.value)
  const focusedWorkspaceSession = computed(() => (
    focusedSecondaryPane.value
      ? (host.snapshot.value.sessions.find(item => item.id === focusedSecondaryPane.value!.sessionId) ?? null)
      : host.session.value
  ))
  const focusedWorkspaceProject = computed(() => {
    const pane = focusedSecondaryPane.value
    if (!pane) return !host.activeId.value ? host.activeProject ?? null : null
    if (pane.sessionId) return null
    const pid = pane.projectId || host.projectId.value
    return host.snapshot.value.projects.find(project => project.id === pid) ?? null
  })
  const focusedWorkspaceItems = computed(() => (
    focusedSecondaryPane.value
      ? (paneItemsMap[focusedSecondaryPane.value.id] ?? [])
      : host.displayedItems
  ))
  const focusedWorkspaceTask = computed(() => {
    const sid = focusedSessionId.value
    return sid ? host.snapshot.value.tasks?.find(task => task.sessionIds.includes(sid)) ?? null : null
  })
  const focusedWorkspaceRefreshing = computed(() => (
    focusedSecondaryPane.value
      ? (splitPaneRefs.get(focusedSecondaryPane.value.id)?.isRefreshing() ?? false)
      : (host.loading.value || host.transcript.loading || host.transcript.waitingForRuntime)
  ))
  const workspaceOverlayContext = computed(() => {
    if (!workspaceOverlayMode.value) return null
    const target = focusedWorkspaceSession.value
    if (target) {
      const project = host.snapshot.value.projects.find(item => item.id === target.projectId)?.name
      return { title: target.title || t('新会话'), ...(project ? { project } : {}), agentId: target.agentId }
    }
    const proj = focusedWorkspaceProject.value
    return { title: t('新会话'), ...(proj ? { project: proj.name } : {}) }
  })
  const conversationStyle = computed(() => (
    workspaceOverlayMode.value
      ? { '--kona-overlay-workspace-width': overlayWorkspaceWidth.value ? `${overlayWorkspaceWidth.value}px` : `${DEFAULT_OVERLAY_WORKSPACE_PERCENT}%` }
      : undefined
  ))

  function persistSplitLayout() {
    savePersistedSplitState({
      sessionIds: secondaryPanes.value.map(pane => pane.sessionId).filter(Boolean),
      weights: paneWeights.value,
    })
  }

  watch(() => host.snapshot.value.sessions, sessions => {
    if (!restoredSplitPanes && sessions.length) {
      restoredSplitPanes = true
      const persisted = readPersistedSplitState()
      const validIds = persisted.sessionIds.filter(id => id && id !== host.activeId.value && sessions.some(item => item.id === id && !item.archived))
      if (validIds.length) {
        secondaryPanes.value = validIds.map(id => ({ id: 'pane-' + crypto.randomUUID().slice(0, 8), sessionId: id }))
        paneWeights.value = normalizeSplitWeights(1 + secondaryPanes.value.length, persisted.weights)
      }
      return
    }
    if (!secondaryPanes.value.length) return
    const activeSessionIds = new Set(sessions.filter(item => !item.archived).map(item => item.id))
    const remaining = secondaryPanes.value.filter(pane => !pane.sessionId || activeSessionIds.has(pane.sessionId))
    if (remaining.length !== secondaryPanes.value.length) {
      secondaryPanes.value = remaining
      paneWeights.value = normalizeSplitWeights(1 + remaining.length)
      if (!remaining.some(pane => pane.id === focusedPaneId.value)) focusedPaneId.value = 'primary'
      if (zoomedPaneId.value && zoomedPaneId.value !== 'primary' && !remaining.some(pane => pane.id === zoomedPaneId.value)) zoomedPaneId.value = null
      persistSplitLayout()
    }
  })

  function focusPane(id: string) {
    if (id === 'primary' || secondaryPanes.value.some(pane => pane.id === id)) {
      focusedPaneId.value = id
    }
  }

  function openInSplitPane(sessionId = '', projectOverride?: string) {
    host.closeOverlays()

    if (sessionId) {
      if (host.activeId.value === sessionId) {
        focusedPaneId.value = 'primary'
        if (zoomedPaneId.value && zoomedPaneId.value !== 'primary') zoomedPaneId.value = null
        return
      }
      const existing = secondaryPanes.value.find(pane => pane.sessionId === sessionId)
      if (existing) {
        focusedPaneId.value = existing.id
        if (zoomedPaneId.value && zoomedPaneId.value !== existing.id) zoomedPaneId.value = null
        return
      }
    }

    const enteringMultiPane = secondaryPanes.value.length === 0
    if (enteringMultiPane && host.workspaceOpen.value) host.collapseWorkspace()

    zoomedPaneId.value = null
    if (secondaryPanes.value.length + 1 < MAX_SPLIT_PANES) {
      const id = 'pane-' + crypto.randomUUID().slice(0, 8)
      secondaryPanes.value = [...secondaryPanes.value, { id, sessionId, ...(projectOverride ? { projectId: projectOverride } : host.activeProject ? { projectId: host.activeProject.id } : {}) }]
      paneWeights.value = normalizeSplitWeights(1 + secondaryPanes.value.length)
      focusedPaneId.value = id
      persistSplitLayout()
      if (!sessionId) void nextTick(() => splitPaneRefs.get(id)?.focusComposer())
      return
    }

    const target = [...secondaryPanes.value].reverse().find(pane => pane.id !== focusedPaneId.value) ?? secondaryPanes.value.at(-1)
    if (target) {
      target.sessionId = sessionId
      focusedPaneId.value = target.id
      persistSplitLayout()
      if (!sessionId) void nextTick(() => splitPaneRefs.get(target.id)?.focusComposer())
    }
  }

  async function closePane(paneId: string) {
    if (paneId === 'primary') {
      const promoted = secondaryPanes.value[0]
      if (!promoted) return
      const rest = secondaryPanes.value.slice(1)
      delete paneItemsMap[promoted.id]
      secondaryPanes.value = rest
      paneWeights.value = normalizeSplitWeights(1 + rest.length)
      if (focusedPaneId.value === promoted.id || !rest.some(pane => pane.id === focusedPaneId.value)) focusedPaneId.value = 'primary'
      if (zoomedPaneId.value === promoted.id || rest.length === 0) zoomedPaneId.value = null
      persistSplitLayout()
      await host.select(promoted.sessionId)
      return
    }
    const index = secondaryPanes.value.findIndex(pane => pane.id === paneId)
    if (index < 0) return
    delete paneItemsMap[paneId]
    const next = secondaryPanes.value.filter(pane => pane.id !== paneId)
    secondaryPanes.value = next
    paneWeights.value = normalizeSplitWeights(1 + next.length)
    if (focusedPaneId.value === paneId) {
      focusedPaneId.value = next[index - 1]?.id ?? 'primary'
    }
    if (zoomedPaneId.value === paneId || next.length === 0) zoomedPaneId.value = null
    persistSplitLayout()
  }

  function toggleZoomPane(paneId: string) {
    zoomedPaneId.value = zoomedPaneId.value === paneId ? null : paneId
    focusPane(paneId)
  }

  function paneFlexStyle(index: number) {
    if (!isMultiPane.value || zoomedPaneId.value) return undefined
    const weight = paneWeights.value[index] ?? (100 / (1 + secondaryPanes.value.length))
    return { flex: `${weight} 1 0%` }
  }

  function startPaneResize(dividerIndex: number, event: PointerEvent) {
    const container = panesContainer.value
    if (!container || event.button !== 0) return
    event.preventDefault()
    const totalWidth = container.getBoundingClientRect().width
    if (totalWidth <= 0) return
    cancelResize?.()
    const handle = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
    handle?.setAttribute('data-dragging', '')
    const startX = event.clientX
    const startWeights = normalizeSplitWeights(1 + secondaryPanes.value.length, paneWeights.value)
    const move = (moveEvent: PointerEvent) => {
      const deltaPercent = ((moveEvent.clientX - startX) / totalWidth) * 100
      paneWeights.value = resizeSplitWeights(startWeights, dividerIndex, deltaPercent)
    }
    const cleanup = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      handle?.removeAttribute('data-dragging')
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      if (cancelResize === cleanup) cancelResize = null
    }
    const stop = () => {
      cleanup()
      persistSplitLayout()
    }
    cancelResize = cleanup
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  }

  function resetPaneWeights() {
    paneWeights.value = normalizeSplitWeights(1 + secondaryPanes.value.length)
    persistSplitLayout()
  }

  function startOverlayResize(event: PointerEvent) {
    const container = host.conversationRoot.value
    if (!container || event.button !== 0) return
    event.preventDefault()
    cancelResize?.()
    const handle = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
    handle?.setAttribute('data-dragging', '')
    const containerWidth = container.getBoundingClientRect().width
    const currentWidth = overlayWorkspaceWidth.value ?? Math.round((containerWidth * DEFAULT_OVERLAY_WORKSPACE_PERCENT) / 100)
    const startX = event.clientX
    const move = (moveEvent: PointerEvent) => {
      const delta = startX - moveEvent.clientX
      overlayWorkspaceWidth.value = clampOverlayWorkspaceWidth(currentWidth + delta, containerWidth)
    }
    const cleanup = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      handle?.removeAttribute('data-dragging')
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      if (cancelResize === cleanup) cancelResize = null
    }
    const stop = () => {
      cleanup()
      if (overlayWorkspaceWidth.value) saveOverlayWorkspaceWidth(overlayWorkspaceWidth.value)
    }
    cancelResize = cleanup
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  }

  function resetOverlayWidth() {
    overlayWorkspaceWidth.value = null
    try { localStorage.removeItem('kona.layout.overlayWorkspaceWidth') } catch {}
  }

  function handleSecondarySessionCreated(pane: SplitPaneEntry, id: string) {
    pane.sessionId = id
    persistSplitLayout()
    void host.refresh()
  }

  function resolveDropAt(x: number, y: number): SessionDropTarget | null {
    if (host.compact.value || host.overlaysOpen()) return null
    const column = host.conversationRoot.value
    if (!column) return null
    const hostRect = column.getBoundingClientRect()
    const paneEls = panesContainer.value
      ? Array.from(panesContainer.value.querySelectorAll<HTMLElement>(':scope > .conversation-primary, :scope > .split-pane'))
          .filter(el => el.getClientRects().length > 0)
      : []
    const paneRects = paneEls.map(el => {
      const r = el.getBoundingClientRect()
      return { left: r.left, top: r.top, width: r.width, height: r.height }
    })
    const paneCount = isMultiPane.value && !zoomedPaneId.value ? 1 + secondaryPanes.value.length : 1
    return resolveSessionDropTarget(
      x,
      y,
      { left: hostRect.left, top: hostRect.top, width: hostRect.width, height: hostRect.height },
      paneRects,
      paneCount,
    )
  }

  async function dropSessionAtTarget(sessionId: string, target: SessionDropTarget) {
    if (!sessionId) return
    host.closeOverlays()

    if (host.activeId.value === sessionId) {
      focusPane('primary')
      if (zoomedPaneId.value && zoomedPaneId.value !== 'primary') zoomedPaneId.value = null
      return
    }
    const existing = secondaryPanes.value.find(pane => pane.sessionId === sessionId)
    if (existing) {
      focusPane(existing.id)
      if (zoomedPaneId.value && zoomedPaneId.value !== existing.id) zoomedPaneId.value = null
      return
    }

    if (target.mode === 'replace') {
      if (target.paneIndex === 0) {
        focusPane('primary')
        await host.select(sessionId)
        return
      }
      const pane = secondaryPanes.value[target.paneIndex - 1]
      if (pane) {
        pane.sessionId = sessionId
        focusPane(pane.id)
        persistSplitLayout()
      }
      return
    }

    if (secondaryPanes.value.length + 1 >= MAX_SPLIT_PANES) {
      const pane = secondaryPanes.value[Math.min(secondaryPanes.value.length - 1, Math.max(0, target.paneIndex - 1))]
      if (pane) {
        pane.sessionId = sessionId
        focusPane(pane.id)
        persistSplitLayout()
      }
      return
    }

    const enteringMultiPane = secondaryPanes.value.length === 0
    if (enteringMultiPane && host.workspaceOpen.value) host.collapseWorkspace()
    zoomedPaneId.value = null

    if (target.insertIndex === 0) {
      const previousPrimaryId = host.activeId.value
      const shiftedId = 'pane-' + crypto.randomUUID().slice(0, 8)
      secondaryPanes.value = [
        { id: shiftedId, sessionId: previousPrimaryId, ...(host.activeProject ? { projectId: host.activeProject.id } : {}) },
        ...secondaryPanes.value,
      ]
      paneWeights.value = normalizeSplitWeights(1 + secondaryPanes.value.length)
      focusPane('primary')
      await host.select(sessionId)
      persistSplitLayout()
      return
    }

    const newPaneId = 'pane-' + crypto.randomUUID().slice(0, 8)
    const insertAt = Math.min(secondaryPanes.value.length, Math.max(0, target.insertIndex - 1))
    const next = [...secondaryPanes.value]
    next.splice(insertAt, 0, { id: newPaneId, sessionId })
    secondaryPanes.value = next
    paneWeights.value = normalizeSplitWeights(1 + next.length)
    focusPane(newPaneId)
    persistSplitLayout()
  }

  return {
    secondaryPanes, focusedPaneId, zoomedPaneId, paneItemsMap, splitPaneRefs, panesContainer,
    isMultiPane, workspaceOverlayMode, canAddSplitPane, openSessionIds, focusedSecondaryPane, focusedSessionId,
    focusedWorkspaceSession, focusedWorkspaceProject, focusedWorkspaceItems, focusedWorkspaceTask, focusedWorkspaceRefreshing,
    workspaceOverlayContext, conversationStyle,
    persistSplitLayout, focusPane, openInSplitPane, closePane, toggleZoomPane, paneFlexStyle, startPaneResize, resetPaneWeights,
    startOverlayResize, resetOverlayWidth, handleSecondarySessionCreated, resolveDropAt, dropSessionAtTarget,
  }
}
