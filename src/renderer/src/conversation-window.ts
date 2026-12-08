import type { ConversationEntry } from './conversation-presentation'

function hasPending(entry: ConversationEntry): boolean {
  if ('item' in entry) return entry.item.state === 'pending' && !!entry.item.requestId
  return 'turn' in entry && entry.visible.some(hasPending)
}
/** Presentation paging never drops actionable requests. Search is explicitly scoped to its results. */
export function conversationWindow(entries: ConversationEntry[], limit: number, searchId = '') {
  const searchAt = searchId ? entries.findIndex(entry => entry.id === searchId) : -1
  if (searchAt >= 0) { const start = Math.max(0, searchAt - 10); return { visible: entries.slice(start, start + 80), hidden: 0 } }
  const start = Math.max(0, entries.length - limit)
  const pending = entries.slice(0, start).filter(hasPending)
  return { visible: [...pending, ...entries.slice(start)], hidden: start - pending.length }
}
