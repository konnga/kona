import type { WorkbuddyAgent } from './workbuddy-account'

// Internal main → service payload. Never returned by a renderer-facing method.
export interface WorkbuddyRuntimeCredential { access: string; expiresAt: number; uid: string; domain: string; enterpriseId: string }
export function isWorkbuddyAgent(id: unknown): id is WorkbuddyAgent { return id === 'workbuddy' || id === 'workbuddy-ai' }
