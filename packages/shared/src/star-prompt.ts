import { KONA_GITHUB_OWNER, KONA_GITHUB_REPO } from './app-update'

export const KONA_REPOSITORY = `${KONA_GITHUB_OWNER}/${KONA_GITHUB_REPO}`
export const KONA_REPOSITORY_URL = `https://github.com/${KONA_REPOSITORY}`
export const STAR_PROMPT_FILE = 'star-prompt.json'
// Ask after completed work rather than at launch; every declined ask doubles the distance and starts a cooldown.
export const STAR_PROMPT_INITIAL_STEP = 3
export const STAR_PROMPT_MAX_STEP = 1024
export const STAR_PROMPT_COOLDOWN_MS = 3 * 24 * 60 * 60 * 1000

export type StarPromptMode = 'gh' | 'web'
/** null: gh could not tell, so the browser must handle it instead of a broken direct action. */
export type StarredCheck = boolean | null

export interface StarPromptState {
  completedRuns: number
  baselineRuns: number
  step: number
  deferredUntil: number | null
  completed: boolean
}

export type StarPromptDecision = { prompt: false } | { prompt: true; mode: StarPromptMode }

export interface StarPromptBridge {
  /** Reports runs that finished cleanly; resolves once the main process has decided whether to ask. */
  starPromptRunCompleted(count?: number, runIds?: readonly string[]): Promise<StarPromptDecision>
  /** Later: double the distance to the next ask and start the cooldown. */
  starPromptDismiss(): Promise<void>
  /** Stars through the signed-in gh account; resolves false when the browser has to take over. */
  starPromptStar(): Promise<boolean>
  /** Notifies other windows when the prompt was dismissed or completed elsewhere. */
  onStarPromptResolved?: (listener: () => void) => () => void
}

export function emptyStarPromptState(): StarPromptState {
  return { completedRuns: 0, baselineRuns: 0, step: STAR_PROMPT_INITIAL_STEP, deferredUntil: null, completed: false }
}

export function parseStarPromptState(input: unknown): StarPromptState {
  const state = emptyStarPromptState()
  if (!input || typeof input !== 'object') return state
  const record = input as Record<string, unknown>
  const count = (key: string): number | undefined => {
    const value = record[key]
    return Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : undefined
  }
  state.completedRuns = count('completedRuns') ?? 0
  state.baselineRuns = Math.min(state.completedRuns, count('baselineRuns') ?? 0)
  state.step = Math.min(STAR_PROMPT_MAX_STEP, Math.max(STAR_PROMPT_INITIAL_STEP, count('step') ?? STAR_PROMPT_INITIAL_STEP))
  state.deferredUntil = count('deferredUntil') ?? null
  state.completed = record.completed === true
  return state
}

export function starPromptDue(state: StarPromptState, now: number): boolean {
  if (state.completed) return false
  if (state.deferredUntil !== null && state.deferredUntil > now) return false
  return state.completedRuns - state.baselineRuns >= state.step
}

export function deferStarPrompt(state: StarPromptState, now: number): StarPromptState {
  return { ...state, baselineRuns: state.completedRuns, step: Math.min(state.step * 2, STAR_PROMPT_MAX_STEP), deferredUntil: now + STAR_PROMPT_COOLDOWN_MS }
}
