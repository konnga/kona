export interface ConversationTiming { startedAt?: number; completedAt?: number; durationMs?: number }
export interface ConversationLink { title: string; url: string }
export interface ConversationDiff { path: string; change?: 'add' | 'update' | 'delete'; diff: string }
export interface ConversationAgent { id: string; status: string; message?: string; model?: string; path?: string }
export interface ConversationDetails {
  type: 'plan' | 'collaboration' | 'context' | 'review' | 'image-generation' | 'unknown'
  entries?: { label: string; value: string }[]
  agents?: ConversationAgent[]
  steps?: { text: string; status?: string }[]
  raw?: string
}
