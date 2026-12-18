import { t } from './i18n'
import { conversationUserText } from './conversation-user-text'
import type { ChatItem } from './protocol'

export interface ConversationStop {
  id: string
  prompt: string
  reply: string
  createdAt?: number
}

export function conversationIdentity(item: ChatItem): string {
  return item.turnId && item.nativeItemId ? `native:${item.turnId}:${item.nativeItemId}` : item.id
}

export function isBrowserCompletion(item: ChatItem): boolean {
  return item.kind === 'assistant' && !!item.nativeItemId && /^::browser-complete\{title="[^"\r\n]*"\}\s*$/.test(item.text)
}

export function isConversationPrompt(item: ChatItem): boolean {
  return item.kind === 'user' && item.presentation !== 'context'
}

/** Keep a short reading preview per prompt. Never attach a reply from another turn. */
export function conversationTrail(items: readonly ChatItem[]): ConversationStop[] {
  const stops = new Map<string, ConversationStop>()
  let user: ChatItem | undefined
  let stop: ConversationStop | undefined
  let hasFinal = false
  for (const item of items) {
    if (isConversationPrompt(item)) {
      const prompt = conversationUserText(item).trim() || item.attachments?.[0]?.name || item.images?.[0]?.name || t('用户消息')
      const startedAt = item.timing?.startedAt ?? 0
      const createdAt = Number.isFinite(startedAt) && startedAt > 0 ? startedAt : item.createdAt
      stop = { id: conversationIdentity(item), prompt: prompt.slice(0, 240), reply: '',
        ...(Number.isFinite(createdAt) && createdAt > 0 ? { createdAt } : {}) }
      stops.set(stop.id, stop)
      user = item
      hasFinal = false
    } else if (stop && user && item.kind === 'assistant' && !item.questionSet && item.presentation !== 'context' && !isBrowserCompletion(item)) {
      if (item.sessionId !== user.sessionId) continue
      if (item.turnId && user.turnId ? item.turnId !== user.turnId : item.runId && user.runId && item.runId !== user.runId) continue
      const final = item.messagePhase === 'final_answer'
      if (hasFinal && !final) continue
      const reply = item.text.trim()
      if (reply) { stop.reply = reply.slice(0, 640); hasFinal = final }
    }
  }
  return [...stops.values()]
}
