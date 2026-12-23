import type { ChatItem } from '@kona/shared/protocol'
import type { ConversationQuestionReply, ConversationQuestionSet } from '@kona/shared/conversation-questions'
import { record } from './json-process'

export function codexAsyncQuestions(item: Record<string, any>): ConversationQuestionSet | undefined {
  if (item.delivery !== 'async' || typeof item.id !== 'string' || !item.id || item.id.length > 4096
    || !Array.isArray(item.questions) || !item.questions.length || item.questions.length > 30) return
  const questions = []
  for (const [index, raw] of item.questions.entries()) {
    const q = record(raw)
    if (typeof q.title !== 'string' || !q.title.trim() || q.title.length > 10000 || q.options != null
      && (!Array.isArray(q.options) || q.options.length > 100 || q.options.some((v: unknown) => typeof v !== 'string' || v.length > 2000))) return
    questions.push({ id: JSON.stringify(['request_user_input_async', item.id, index]), title: q.title, options: q.options ?? [] })
  }
  return { delivery: 'async', questions, resolution: 'unconfirmed' }
}

/** Match the entire known envelope; prose, quoted examples and malformed payloads stay visible. */
export function codexQuestionReplies(text: string): ConversationQuestionReply[] | undefined {
  if (text.length > 150000) return
  const match = text.match(/^\s*<send_user_message_question_reply>\s*([\s\S]+?)\s*<\/send_user_message_question_reply>\s*$/)
  if (!match) return
  try {
    const values: unknown = JSON.parse(match[1]!)
    if (!Array.isArray(values) || !values.length || values.length > 30) return
    const replies: ConversationQuestionReply[] = [], ids = new Set<string>()
    for (const raw of values) {
      const r = record(raw)
      if (typeof r.questionItemId !== 'string' || r.questionItemId.length > 5000 || typeof r.question !== 'string' || !r.question || r.question.length > 10000
        || typeof r.answer !== 'string' || r.answer.length > 20000) return
      const id: unknown = JSON.parse(r.questionItemId)
      if (!Array.isArray(id) || id.length !== 3 || id[0] !== 'request_user_input_async' || typeof id[1] !== 'string' || !id[1]
        || !Number.isSafeInteger(id[2]) || id[2] < 0 || id[2] >= 30) return
      const questionId = JSON.stringify(id)
      if (ids.has(questionId)) return
      ids.add(questionId); replies.push({ questionId, question: r.question, answer: r.answer })
    }
    return replies
  } catch { return }
}

export function applyCodexQuestionReplies<T extends Pick<ChatItem, 'questionSet'>>(item: T, replies: readonly ConversationQuestionReply[]): T {
  if (!item.questionSet) return item
  const questions = item.questionSet.questions.map(q => {
    const reply = replies.find(r => r.questionId === q.id && r.question === q.title)
    return reply ? { ...q, answer: reply.answer } : q
  })
  const answered = questions.every(q => q.answer !== undefined)
  return { ...item, questionSet: { ...item.questionSet, questions, ...(answered ? { resolution: 'answered' } : {}) } }
}

export function codexQuestionReplyText(replies: readonly ConversationQuestionReply[]): string {
  return `<send_user_message_question_reply>\n${JSON.stringify(replies.map(r => ({ questionItemId: r.questionId, question: r.question, answer: r.answer })))}\n</send_user_message_question_reply>`
}
