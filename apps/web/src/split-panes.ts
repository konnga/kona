export const MAX_SPLIT_PANES = 3
export const MIN_PANE_PERCENT = 22
export const DEFAULT_OVERLAY_WORKSPACE_PERCENT = 58
export const MIN_OVERLAY_WORKSPACE_PX = 420

export interface SplitPaneEntry {
  id: string
  sessionId: string
  projectId?: string
}

export interface PersistedSplitState {
  sessionIds: string[]
  weights: number[]
}

const SPLIT_STORAGE_KEY = 'kona.layout.splitPanes'
const OVERLAY_WIDTH_KEY = 'kona.layout.overlayWorkspaceWidth'

export function normalizeSplitWeights(count: number, weights?: readonly number[]): number[] {
  if (count <= 0) return []
  if (count === 1) return [100]
  if (!weights || weights.length !== count || weights.some(value => !Number.isFinite(value) || value <= 0)) {
    const equal = 100 / count
    return Array.from({ length: count }, () => equal)
  }
  const sum = weights.reduce((total, value) => total + value, 0)
  if (!Number.isFinite(sum) || sum <= 0) {
    const equal = 100 / count
    return Array.from({ length: count }, () => equal)
  }
  const scaled = weights.map(value => (value / sum) * 100)
  const min = Math.min(MIN_PANE_PERCENT, 100 / count)
  const clamped = scaled.map(value => Math.max(min, value))
  const clampedSum = clamped.reduce((total, value) => total + value, 0)
  return clamped.map(value => (value / clampedSum) * 100)
}

export function resizeSplitWeights(
  weights: readonly number[],
  dividerIndex: number,
  deltaPercent: number,
  minPercent = MIN_PANE_PERCENT,
): number[] {
  if (dividerIndex < 0 || dividerIndex >= weights.length - 1 || !Number.isFinite(deltaPercent)) {
    return [...weights]
  }
  const normalized = normalizeSplitWeights(weights.length, weights)
  const left = normalized[dividerIndex]!
  const right = normalized[dividerIndex + 1]!
  const pairTotal = left + right
  const min = Math.min(minPercent, pairTotal / 2)
  const nextLeft = Math.min(pairTotal - min, Math.max(min, left + deltaPercent))
  const nextRight = pairTotal - nextLeft
  const result = [...normalized]
  result[dividerIndex] = nextLeft
  result[dividerIndex + 1] = nextRight
  return result
}

export function clampOverlayWorkspaceWidth(widthPx: number, containerWidthPx: number): number {
  if (!Number.isFinite(containerWidthPx) || containerWidthPx <= 0) {
    return Math.max(MIN_OVERLAY_WORKSPACE_PX, Math.round(widthPx))
  }
  const maxWidth = Math.max(320, Math.round(containerWidthPx * 0.92))
  const minWidth = Math.min(MIN_OVERLAY_WORKSPACE_PX, maxWidth)
  return Math.round(Math.min(maxWidth, Math.max(minWidth, widthPx)))
}

export function readPersistedSplitState(): PersistedSplitState {
  try {
    const raw = localStorage.getItem(SPLIT_STORAGE_KEY)
    if (!raw) return { sessionIds: [], weights: [] }
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { sessionIds: [], weights: [] }
    const record = parsed as Record<string, unknown>
    const sessionIds = Array.isArray(record.sessionIds)
      ? record.sessionIds.filter((id): id is string => typeof id === 'string').slice(0, MAX_SPLIT_PANES - 1)
      : []
    const weights = Array.isArray(record.weights)
      ? record.weights.filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0)
      : []
    return { sessionIds, weights }
  } catch {
    return { sessionIds: [], weights: [] }
  }
}

export function savePersistedSplitState(state: PersistedSplitState): void {
  try {
    if (!state.sessionIds.length) {
      localStorage.removeItem(SPLIT_STORAGE_KEY)
      return
    }
    localStorage.setItem(SPLIT_STORAGE_KEY, JSON.stringify({
      sessionIds: state.sessionIds.slice(0, MAX_SPLIT_PANES - 1),
      weights: state.weights,
    }))
  } catch {}
}

export function readOverlayWorkspaceWidth(): number | null {
  try {
    const value = Number(localStorage.getItem(OVERLAY_WIDTH_KEY))
    return Number.isFinite(value) && value >= 320 ? Math.round(value) : null
  } catch {
    return null
  }
}

export function saveOverlayWorkspaceWidth(widthPx: number): void {
  try {
    localStorage.setItem(OVERLAY_WIDTH_KEY, String(Math.round(widthPx)))
  } catch {}
}
