export interface VirtualWheelOptions {
  /** Whether virtual wheel interception is active. */
  isActive: () => boolean
  /** Returns the current scrollable viewport element. */
  getViewport: () => HTMLElement | undefined
  /** Row height used to normalize DOM_DELTA_LINE wheel events. */
  getLineHeight: () => number
  /** Synchronously applies the next scrollTop (and optional diagonal scrollLeft) inside rAF. */
  onScrollTo: (nextScrollTop: number, nextScrollLeft?: number) => void
}

function hasScrollableDescendant(
  target: EventTarget | null,
  boundary: HTMLElement,
  deltaY: number,
): boolean {
  let node = target instanceof HTMLElement ? target : null
  while (node && node !== boundary) {
    if (node.scrollHeight > node.clientHeight + 1) {
      const overflowY = window.getComputedStyle(node).overflowY
      if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') {
        const canUp = deltaY < 0 && node.scrollTop > 0.5
        const canDown = deltaY > 0 && node.scrollTop + node.clientHeight < node.scrollHeight - 0.5
        if (canUp || canDown) return true
      }
    }
    node = node.parentElement
  }
  return false
}

/**
 * Intercepts vertical wheel events in requestAnimationFrame (rc-virtual-list pattern)
 * so Chromium compositor scrolling cannot run ahead of virtualized DOM rendering and expose blanks.
 */
export function attachVirtualWheel(element: HTMLElement, options: VirtualWheelOptions): () => void {
  let pendingDeltaY = 0
  let pendingDeltaX = 0
  let frameId = 0
  let lockTimer: ReturnType<typeof setTimeout> | undefined
  let scrollLocked = false

  function lockScroll() {
    scrollLocked = true
    if (lockTimer) clearTimeout(lockTimer)
    lockTimer = setTimeout(() => {
      lockTimer = undefined
      scrollLocked = false
    }, 100)
  }

  function normalizeDelta(raw: number, mode: number, viewportSize: number): number {
    if (mode === 1) return raw * Math.max(16, options.getLineHeight())
    if (mode === 2) return raw * Math.max(48, viewportSize)
    return raw
  }

  function flush() {
    frameId = 0
    const deltaY = pendingDeltaY
    const deltaX = pendingDeltaX
    pendingDeltaY = 0
    pendingDeltaX = 0
    if ((!deltaY && !deltaX) || !options.isActive()) return
    const viewport = options.getViewport()
    if (!viewport) return
    const maxScrollY = Math.max(0, viewport.scrollHeight - viewport.clientHeight)
    const maxScrollX = Math.max(0, viewport.scrollWidth - viewport.clientWidth)
    const nextTop =
      maxScrollY > 0.5 ? Math.max(0, Math.min(maxScrollY, viewport.scrollTop + deltaY)) : viewport.scrollTop
    const nextLeft =
      deltaX && maxScrollX > 0.5
        ? Math.max(0, Math.min(maxScrollX, viewport.scrollLeft + deltaX))
        : undefined
    if (nextTop !== viewport.scrollTop || (nextLeft !== undefined && nextLeft !== viewport.scrollLeft)) {
      options.onScrollTo(nextTop, nextLeft)
    }
  }

  function onWheel(event: WheelEvent) {
    if (event.defaultPrevented || !options.isActive() || event.ctrlKey || event.deltaY === 0) return
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return
    const viewport = options.getViewport()
    if (!viewport) return
    const maxScrollY = Math.max(0, viewport.scrollHeight - viewport.clientHeight)
    if (maxScrollY <= 0.5) return

    const deltaY = normalizeDelta(event.deltaY, event.deltaMode, viewport.clientHeight)
    if (!deltaY) return
    if (hasScrollableDescendant(event.target, viewport, deltaY)) return

    const projectedTop = viewport.scrollTop + pendingDeltaY
    const atTop = projectedTop <= 0.5
    const atBottom = projectedTop >= maxScrollY - 0.5
    const scrollingPastEdge = (atTop && deltaY < 0) || (atBottom && deltaY > 0)

    if (scrollingPastEdge && !scrollLocked) return

    event.preventDefault()
    if (!scrollingPastEdge) lockScroll()
    pendingDeltaY += deltaY
    if (event.deltaX !== 0) {
      pendingDeltaX += normalizeDelta(event.deltaX, event.deltaMode, viewport.clientWidth)
    }

    if (typeof requestAnimationFrame === 'undefined') {
      flush()
    } else if (!frameId) {
      frameId = requestAnimationFrame(flush)
    }
  }

  element.addEventListener('wheel', onWheel, { passive: false })

  return () => {
    element.removeEventListener('wheel', onWheel)
    if (frameId && typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(frameId)
    frameId = 0
    pendingDeltaY = 0
    pendingDeltaX = 0
    if (lockTimer) clearTimeout(lockTimer)
    lockTimer = undefined
    scrollLocked = false
  }
}

/** Synchronously flushes CodeMirror 6's viewport measurement inside the current rAF before paint. */
export function flushEditorMeasure(view: { measure?: (flush?: boolean) => void; requestMeasure: () => void }) {
  if (typeof view.measure === 'function') view.measure(true)
  else view.requestMeasure()
}
