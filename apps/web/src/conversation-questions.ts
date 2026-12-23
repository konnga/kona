import type { ChatItem } from '@kona/shared/protocol'
import type { NativeCurrentWork } from '@kona/shared/native-history'

/** Reconcile display receipts by exact question identity, never by matching nearby prose. */
export function conversationQuestions(items: readonly ChatItem[], work?: NativeCurrentWork | null): ChatItem[] {
  const replies = items.flatMap(item => (item.questionReplies ?? []).map(reply => ({ ...reply, turnId: item.turnId })))
  const observed = new Map((work?.questions ?? []).map(item => [JSON.stringify([item.turnId, item.nativeItemId]), item]))
  return items.map(item => {
    const source = observed.get(JSON.stringify([item.turnId, item.nativeItemId]))
    const set = source?.questionSet ?? item.questionSet
    if (!set) return item
    const questions = set.questions.map(q => {
      const reply = replies.find(r => r.turnId === item.turnId && r.questionId === q.id && r.question === q.title)
      return reply ? { ...q, answer: reply.answer } : q
    })
    return { ...item, questionSet: { ...set, questions, ...(questions.every(q => q.answer !== undefined) ? { resolution: 'answered' as const } : {}) } }
  })
}

export function questionMessageText(item: ChatItem): string {
  const set = item.questionSet
  if (!set) return item.text
  const plain = set.questions.map(q => [q.title, ...q.options.map(o => `- ${o}`)].join('\n')).join('\n\n')
  return item.text.trim() === plain.trim() ? '' : item.text
}
