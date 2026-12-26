import type { WorkspaceTabKind } from './workspace-tabs'

export interface FloatingWorkspaceBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface FloatingWorkspaceTabSummary {
  id: string
  title: string
  kind: WorkspaceTabKind
  active: boolean
  tooltip?: string
}

export interface FloatingWorkspaceSummary {
  count: number
  open: boolean
  activeTitle: string
  activeKind: WorkspaceTabKind | null
  items: FloatingWorkspaceTabSummary[]
}

export const FLOATING_MIN_WIDTH = 440
export const FLOATING_MIN_HEIGHT = 320
export const FLOATING_EDGE_MARGIN = 12
const STORAGE_KEY = 'kona.layout.floatingWorkspace'

export function floatingStatusBarHeight(viewportWidth: number): number {
  return viewportWidth <= 767 ? 44 : 34
}

export function floatingTopInset(): number {
  if (typeof document !== 'undefined' && document.documentElement.dataset.windowChrome === 'macos') {
    return 56
  }
  return FLOATING_EDGE_MARGIN
}

export function defaultFloatingBounds(viewportWidth: number, viewportHeight: number, topInset = floatingTopInset()): FloatingWorkspaceBounds {
  const statusBar = floatingStatusBarHeight(viewportWidth)
  const availW = Math.max(FLOATING_MIN_WIDTH, viewportWidth - FLOATING_EDGE_MARGIN * 2)
  const availH = Math.max(FLOATING_MIN_HEIGHT, viewportHeight - statusBar - topInset - FLOATING_EDGE_MARGIN)
  const width = Math.min(780, Math.max(480, Math.round(viewportWidth * 0.56)), availW)
  const height = Math.min(620, Math.max(380, Math.round((viewportHeight - statusBar) * 0.72)), availH)
  const x = Math.max(FLOATING_EDGE_MARGIN, viewportWidth - width - 20)
  const y = Math.max(topInset, viewportHeight - statusBar - height - 14)
  return { x, y, width, height }
}

export function clampFloatingBounds(
  bounds: FloatingWorkspaceBounds,
  viewportWidth: number,
  viewportHeight: number,
  topInset = floatingTopInset(),
): FloatingWorkspaceBounds {
  const statusBar = floatingStatusBarHeight(viewportWidth)
  const maxWidth = Math.max(280, viewportWidth - FLOATING_EDGE_MARGIN * 2)
  const maxHeight = Math.max(240, viewportHeight - statusBar - topInset - FLOATING_EDGE_MARGIN)
  const minWidth = Math.min(FLOATING_MIN_WIDTH, maxWidth)
  const minHeight = Math.min(FLOATING_MIN_HEIGHT, maxHeight)
  const width = Math.round(Math.min(maxWidth, Math.max(minWidth, bounds.width)))
  const height = Math.round(Math.min(maxHeight, Math.max(minHeight, bounds.height)))
  const maxX = Math.max(FLOATING_EDGE_MARGIN, viewportWidth - width - FLOATING_EDGE_MARGIN)
  const maxY = Math.max(topInset, viewportHeight - statusBar - height - FLOATING_EDGE_MARGIN)
  const x = Math.round(Math.min(maxX, Math.max(FLOATING_EDGE_MARGIN, bounds.x)))
  const y = Math.round(Math.min(maxY, Math.max(topInset, bounds.y)))
  return { x, y, width, height }
}

export function loadFloatingBounds(viewportWidth: number, viewportHeight: number): FloatingWorkspaceBounds {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<FloatingWorkspaceBounds>
      if (
        typeof parsed.x === 'number' && Number.isFinite(parsed.x)
        && typeof parsed.y === 'number' && Number.isFinite(parsed.y)
        && typeof parsed.width === 'number' && Number.isFinite(parsed.width)
        && typeof parsed.height === 'number' && Number.isFinite(parsed.height)
      ) {
        return clampFloatingBounds(
          { x: parsed.x, y: parsed.y, width: parsed.width, height: parsed.height },
          viewportWidth,
          viewportHeight,
        )
      }
    }
  } catch {
    // Ignore storage read errors.
  }
  return defaultFloatingBounds(viewportWidth, viewportHeight)
}

export function saveFloatingBounds(bounds: FloatingWorkspaceBounds): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bounds))
  } catch {
    // Ignore storage write errors.
  }
}
