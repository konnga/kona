export interface ConversationTiming { startedAt?: number; completedAt?: number; durationMs?: number }
export interface ConversationLink { title: string; url: string }
export interface ConversationDiff { path: string; change?: 'add' | 'update' | 'delete'; diff: string }
export interface ConversationAgent {
  id: string
  status: string
  message?: string
  model?: string
  path?: string
  agentType?: string
  description?: string
  prompt?: string
  background?: boolean
  spawnDepth?: number
  toolUses?: number
  tokens?: number
  durationMs?: number
  startedAt?: number
  completedAt?: number
  lastActivity?: string
  hasTranscript?: boolean
}
export interface ConversationDetails {
  type: 'plan' | 'collaboration' | 'context' | 'review' | 'image-generation' | 'unknown'
  entries?: { label: string; value: string }[]
  agents?: ConversationAgent[]
  steps?: { text: string; status?: string }[]
  raw?: string
}
