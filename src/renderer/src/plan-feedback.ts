export interface PlanDraftReference {
  taskId: string
  line: number
  excerpt: string
  plan: string
  quote: string
}

export interface PlanFeedback {
  sessionId: string
  text: string
  reference: PlanDraftReference
}
