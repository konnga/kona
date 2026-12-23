import { t } from '@kona/shared/i18n'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { ChatItem } from '@kona/shared/protocol'
import { conversationTrail } from '@kona/shared/conversation-trail'
import type { NativeHistoryPage, NativeThread, NativeThreadPage } from '@kona/shared/native-history'

export interface NativeHistoryReader {
  list(cursor?: string, search?: string): Promise<NativeThreadPage>
  thread(id: string): Promise<NativeThread>
  read(id: string, cursor?: string): Promise<NativeHistoryPage>
  close(): Promise<void>
  error(error: unknown): Error
}

/** Stable display boundaries before paging; these are view IDs, not native resume/run IDs. */
export function historyTurns(items: ChatItem[]): ChatItem[] {
  let turn = ''
  return items.map(item => {
    if (item.kind === 'user') turn = item.id
    const value = item.turnId || item.runId || turn
    if (item.presentation === 'turn-end') turn = ''
    return value && !item.turnId ? { ...item, turnId: value } : item
  })
}

// Vendors without an item cursor replay a bounded snapshot. Tie local pagination
// to the exact transcript so a concurrent edit cannot silently skip messages.
export function historyPage(thread: NativeThread, items: ChatItem[], cursor?: string): NativeHistoryPage {
  items = historyTurns(items)
  const revision = createHash('sha256').update(JSON.stringify(items.map(({ createdAt: _time, ...item }) => item))).digest('hex').slice(0, 24)
  let end = items.length
  if (cursor) {
    let parsed
    try { parsed = z.object({ id: z.string(), revision: z.string(), end: z.number().int().nonnegative() }).strict().parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'))) }
    catch { throw new Error(t('历史分页位置无效，请重新打开会话。')) }
    if (parsed.id !== thread.id || parsed.revision !== revision || parsed.end > items.length) throw new Error(t('原生历史已变化，请刷新后重新加载。'))
    end = parsed.end
  }
  const start = Math.max(0, end - 50)
  return { thread: !cursor && start ? { ...thread, promptTrail: conversationTrail(items) } : thread, items: items.slice(start, end), nextCursor: start ? Buffer.from(JSON.stringify({ id: thread.id, revision, end: start })).toString('base64url') : null }
}

export function listOffset(cursor?: string): number {
  if (!cursor) return 0
  if (!/^(0|[1-9]\d{0,6})$/.test(cursor)) throw new Error(t('会话分页位置无效。'))
  return Number(cursor)
}
