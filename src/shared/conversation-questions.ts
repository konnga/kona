/** Display state and reply capability are separate: history never grants a live request. */
export interface ConversationQuestion {
  id: string
  title: string
  options: string[]
  answer?: string
}
export interface ConversationQuestionSet {
  delivery: 'async'
  questions: ConversationQuestion[]
  resolution: 'unconfirmed' | 'pending' | 'sending' | 'answered' | 'skipped' | 'expired' | 'delivery-unknown'
  error?: string | undefined
}
export interface ConversationQuestionReply { questionId: string; question: string; answer: string }
