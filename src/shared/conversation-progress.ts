import type { ChatItem } from './protocol'
import type { NativeCurrentWork } from './native-history'

type Progress = NonNullable<NativeCurrentWork['latestActivity']>
const compact = (text: string) => text.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim().slice(0, 400)

/** Running tools win; completed tools never erase the latest readable reasoning summary. */
export function conversationProgress(items: readonly ChatItem[], turnId: string): Progress | undefined {
  let current = items.filter(item => item.turnId === turnId)
  const user = current.map(item => item.kind).lastIndexOf('user')
  if (user >= 0) current = current.slice(user + 1)
  const backwards = current.slice().reverse()
  const active = backwards.find(item => item.kind === 'tool' && item.state === 'running')
  const thinking = backwards.find(item => item.kind === 'thinking' && item.text.trim())
  const tool = backwards.find(item => item.kind === 'tool' && (item.tool?.summary || item.title))
  const item = active ?? thinking ?? tool
  if (!item) return
  let text = item.kind === 'thinking' ? item.text.trim().split('\n').at(-1)! : item.tool?.summary || item.title
  // Codex can append multiple bold progress headings to a single public summary.
  // Show the current heading here. The full item remains in the transcript.
  if (item.kind === 'thinking' && /^(?:\*\*[^*]+\*\*\s*)+$/.test(text)) {
    text = text.match(/\*\*[^*]+\*\*/g)!.at(-1)!
  }
  return { itemId: item.id, kind: item.kind as 'thinking' | 'tool', text: compact(text), active: item.state === 'running',
    ...(item.tool?.category ? { category: item.tool.category } : {}) }
}

/** A current-work read may be newer than the timeline page from the same refresh. */
export function mergeCurrentOutput(items: readonly ChatItem[], work: NativeCurrentWork | null): ChatItem[] {
  const output = work?.latestOutput
  if (!output || output.turnId !== work.turnId || work.coverage === 'unavailable') return items as ChatItem[]
  return items.map(item => item.id === output.id && item.turnId === output.turnId && item.kind === 'assistant'
    && (item.timing?.completedAt ?? 0) <= (output.timing?.completedAt ?? 0) ? { ...item, ...output } : item)
}
