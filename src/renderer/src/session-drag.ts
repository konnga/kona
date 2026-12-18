import { t } from './i18n'
import { reactive } from 'vue'
import type { AgentId } from '../../shared/protocol'
import type { NativeThread } from '../../shared/native-history'
import { MAX_SPLIT_PANES } from './split-panes'

export type SessionDragPayload =
  | {
      kind: 'session'
      sessionId: string
      title: string
      agentId: AgentId
      project?: string | undefined
    }
  | {
      kind: 'native'
      projectId: string
      thread: NativeThread
      title: string
      agentId: AgentId
      project?: string | undefined
    }

export interface RectBox {
  left: number
  top: number
  width: number
  height: number
}

export interface SessionDropTarget {
  mode: 'split' | 'replace'
  /** For 'split': index in the combined [primary, ...secondary] pane list to insert at (0..paneCount). */
  insertIndex: number
  /** For 'replace': index in the combined [primary, ...secondary] pane list to replace (0..paneCount-1). */
  paneIndex: number
  /** Label shown inside the drop preview overlay. */
  label: string
  /** Preview rect relative to the conversation container. */
  preview: RectBox
}

export interface SessionDragState {
  active: boolean
  payload: SessionDragPayload | null
  x: number
  y: number
  hideGhost: boolean
}

export const sessionDragState = reactive<SessionDragState>({
  active: false,
  payload: null,
  x: 0,
  y: 0,
  hideGhost: false,
})

type DropHandler = (payload: SessionDragPayload, x: number, y: number) => void
let onDropHandler: DropHandler | null = null
let activeAbort: AbortController | null = null
let suppressNextClick = false

export function registerSessionDropHandler(handler: DropHandler | null): void {
  onDropHandler = handler
}

function inside(x: number, y: number, rect: RectBox): boolean {
  return x >= rect.left && x <= rect.left + rect.width && y >= rect.top && y <= rect.top + rect.height
}

export function resolveSessionDropTarget(
  x: number,
  y: number,
  container: RectBox,
  paneRects: readonly RectBox[],
  paneCount: number,
): SessionDropTarget | null {
  if (container.width <= 0 || container.height <= 0 || !inside(x, y, container)) return null
  const pad = 8
  const innerWidth = Math.max(0, container.width - pad * 2)
  const innerHeight = Math.max(0, container.height - pad * 2)
  const canSplit = paneCount < MAX_SPLIT_PANES

  // Single-pane mode: dragging a session onto the conversation always auto-splits (left or right).
  if (paneCount <= 1) {
    const relX = (x - container.left) / container.width
    const leftSide = relX < 0.36
    const halfWidth = Math.max(120, Math.round((innerWidth - 8) / 2))
    return {
      mode: 'split',
      insertIndex: leftSide ? 0 : 1,
      paneIndex: 0,
      label: leftSide ? t('在左侧分屏打开') : t('在右侧分屏打开'),
      preview: {
        left: leftSide ? pad : Math.round(container.width - pad - halfWidth),
        top: pad,
        width: halfWidth,
        height: innerHeight,
      },
    }
  }

  // Multi-pane mode: find which pane the cursor is over (or nearest horizontally if on a divider).
  let paneIndex = paneRects.findIndex(rect => inside(x, y, rect))
  if (paneIndex < 0 && paneRects.length) {
    let bestDistance = Infinity
    paneRects.forEach((rect, index) => {
      const center = rect.left + rect.width / 2
      const distance = Math.abs(x - center)
      if (distance < bestDistance) {
        bestDistance = distance
        paneIndex = index
      }
    })
  }
  if (paneIndex < 0) paneIndex = 0

  const pane = paneRects[paneIndex] ?? container
  const relX = pane.width > 0 ? (x - pane.left) / pane.width : 0.5
  const paneLeftRel = Math.max(0, pane.left - container.left)
  const paneTopRel = Math.max(0, pane.top - container.top)

  if (canSplit && relX < 0.28) {
    const splitWidth = Math.max(120, Math.round(pane.width * 0.48))
    return {
      mode: 'split',
      insertIndex: paneIndex,
      paneIndex,
      label: t('在左侧新增分屏'),
      preview: {
        left: Math.round(paneLeftRel),
        top: Math.round(paneTopRel),
        width: splitWidth,
        height: Math.round(pane.height),
      },
    }
  }

  if (canSplit && relX > 0.72) {
    const splitWidth = Math.max(120, Math.round(pane.width * 0.48))
    return {
      mode: 'split',
      insertIndex: paneIndex + 1,
      paneIndex,
      label: t('在右侧新增分屏'),
      preview: {
        left: Math.round(paneLeftRel + pane.width - splitWidth),
        top: Math.round(paneTopRel),
        width: splitWidth,
        height: Math.round(pane.height),
      },
    }
  }

  return {
    mode: 'replace',
    insertIndex: paneIndex,
    paneIndex,
    label: t('在此分屏打开'),
    preview: {
      left: Math.round(paneLeftRel),
      top: Math.round(paneTopRel),
      width: Math.round(pane.width),
      height: Math.round(pane.height),
    },
  }
}

export function cancelSessionDrag(): void {
  activeAbort?.abort()
  activeAbort = null
  sessionDragState.active = false
  sessionDragState.payload = null
  sessionDragState.hideGhost = false
}

export function startSessionDrag(payload: SessionDragPayload, event: PointerEvent): void {
  if (!event.isPrimary || event.button !== 0) return
  if (event.pointerType === 'touch' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  cancelSessionDrag()

  const pointerId = event.pointerId
  const startX = event.clientX
  const startY = event.clientY
  const controller = new AbortController()
  activeAbort = controller
  let started = false

  const onClickCapture = (clickEvent: MouseEvent) => {
    if (!suppressNextClick) return
    suppressNextClick = false
    clickEvent.preventDefault()
    clickEvent.stopPropagation()
  }

  const clearClickSoon = () => {
    setTimeout(() => {
      suppressNextClick = false
      window.removeEventListener('click', onClickCapture, true)
    }, 60)
  }

  const onMove = (moveEvent: PointerEvent) => {
    if (moveEvent.pointerId !== pointerId) return
    if (!started) {
      if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 6) return
      started = true
      suppressNextClick = true
      window.addEventListener('click', onClickCapture, { capture: true, once: true })
      sessionDragState.active = true
      sessionDragState.payload = payload
    }
    sessionDragState.x = moveEvent.clientX
    sessionDragState.y = moveEvent.clientY
    sessionDragState.hideGhost = Boolean(document.querySelector('.sort-overlay'))
  }

  const onUp = (upEvent: PointerEvent) => {
    if (upEvent.pointerId !== pointerId) return
    const wasStarted = started
    const dropPayload = payload
    cancelSessionDrag()
    if (wasStarted) {
      clearClickSoon()
      onDropHandler?.(dropPayload, upEvent.clientX, upEvent.clientY)
    }
  }

  const onCancel = (cancelEvent: PointerEvent) => {
    if (cancelEvent.pointerId !== pointerId) return
    const wasStarted = started
    cancelSessionDrag()
    if (wasStarted) clearClickSoon()
  }

  const onKeyDown = (keyEvent: KeyboardEvent) => {
    if (keyEvent.key !== 'Escape' || !started) return
    keyEvent.preventDefault()
    cancelSessionDrag()
    clearClickSoon()
  }

  const opts = { capture: true, signal: controller.signal }
  window.addEventListener('pointermove', onMove, opts)
  window.addEventListener('pointerup', onUp, opts)
  window.addEventListener('pointercancel', onCancel, opts)
  window.addEventListener('blur', cancelSessionDrag, { signal: controller.signal })
  window.addEventListener('keydown', onKeyDown, opts)
}
