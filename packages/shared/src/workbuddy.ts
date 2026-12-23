export const WORKBUDDY_CALLBACK = 'http://127.0.0.1:47629/oauth/workbuddy/callback'
export interface WorkBuddyConfig { clientId: string; clientSecret: string; redirectUri: string }
export interface WorkBuddyStatus {
  clientId: string; redirectUri: string; secretSet: boolean; authorized: boolean; authorizing: boolean
  online: boolean | null; checkedAt: number | null; error: string
}
export interface WorkBuddyMessage { id: string; role: 'user' | 'assistant'; text: string; type: string; createdAt: string }
export interface WorkBuddyMessageQuery { offset?: number; afterId?: string }
export interface WorkBuddyMessagePage { messages: WorkBuddyMessage[]; nextOffset: number | null }
export interface WorkBuddyBridge {
  workbuddyStatus(): Promise<WorkBuddyStatus>
  configureWorkbuddy(input: WorkBuddyConfig): Promise<WorkBuddyStatus>
  authorizeWorkbuddy(): Promise<void>
  cancelWorkbuddyAuthorization(): Promise<void>
  forgetWorkbuddy(): Promise<WorkBuddyStatus>
  checkWorkbuddy(): Promise<WorkBuddyStatus>
  workbuddyMessages(input?: WorkBuddyMessageQuery): Promise<WorkBuddyMessagePage>
  sendWorkbuddy(text: string): Promise<{ messageId: string }>
  onWorkbuddyChange(listener: () => void): () => void
}
