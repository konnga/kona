import type { ChatItem, SessionState } from '@kona/shared/protocol'

export type RuntimeTurnPhase = 'starting' | 'stopping' | 'tool' | 'thinking' | 'assistant' | 'processing'

export interface RuntimeTurnSummary {
  phase: RuntimeTurnPhase
  detail?: string
}

const compact = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 160)

/**
 * Derive an honest live status for a Kona-managed turn.
 * Only reports "tool", "thinking", or "assistant" when an active item of that kind exists;
 * gaps between tool calls or model waits fall back to "processing" rather than fabricating "thinking".
 */
export function runtimeTurnSummary(
  state: SessionState,
  items: readonly ChatItem[],
): RuntimeTurnSummary | null {
  if (state === 'stopping') return { phase: 'stopping' }
  if (state === 'starting') return { phase: 'starting' }
  if (state !== 'running') return null

  const lastUser = items.map(item => item.kind).lastIndexOf('user')
  const current = lastUser >= 0 ? items.slice(lastUser + 1) : items

  for (let i = current.length - 1; i >= 0; i--) {
    const item = current[i]!
    if (item.state !== 'running') continue
    if (item.kind === 'tool') {
      const detail = compact(item.tool?.summary || item.title)
      return detail ? { phase: 'tool', detail } : { phase: 'tool' }
    }
    if (item.nativeType === 'subAgent') {
      const detail = compact(item.title)
      return detail ? { phase: 'tool', detail } : { phase: 'tool' }
    }
    if (item.kind === 'thinking') {
      return { phase: 'thinking' }
    }
    if (item.kind === 'assistant') {
      return { phase: 'assistant' }
    }
  }
  return { phase: 'processing' }
}
