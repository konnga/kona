export const DOUBAO_CALLBACK = 'http://127.0.0.1:47630/oauth/doubao/callback'
export const DOUBAO_SCOPES = ['doubao:session:list', 'doubao:session:create', 'doubao:session:get', 'doubao:session_message:list', 'doubao:session.event:write', 'offline_access'] as const
export interface DoubaoConfig { clientId: string; clientSecret: string; redirectUri: string }
export interface DoubaoStatus { clientId: string; redirectUri: string; secretSet: boolean; authorized: boolean; authorizing: boolean; scopes: string[]; error: string }
export interface DoubaoSession { id: string; name: string; status: 'idle' | 'in_progress' | 'failed' | 'requires_action'; createdAt: string; updatedAt: string }
export interface DoubaoItem { id: string; seq: number; kind: 'text' | 'reasoning' | 'artifact' | 'notice'; text: string }
export interface DoubaoMessage { id: string; sessionId: string; role: 'user' | 'assistant'; status: 'in_progress' | 'completed' | 'failed' | 'cancelled'; replyId: string | null; items: DoubaoItem[]; createdAt: string; updatedAt: string }
export interface DoubaoSessionPage { sessions: DoubaoSession[]; nextCursor: string | null }
export interface DoubaoMessagePage { messages: DoubaoMessage[]; nextCursor: string | null }
export interface DoubaoBridge {
  doubaoStatus(): Promise<DoubaoStatus>
  configureDoubao(input: DoubaoConfig): Promise<DoubaoStatus>
  authorizeDoubao(): Promise<void>
  cancelDoubaoAuthorization(): Promise<void>
  forgetDoubao(): Promise<DoubaoStatus>
  doubaoSessions(cursor?: string): Promise<DoubaoSessionPage>
  doubaoSession(id: string): Promise<DoubaoSession>
  doubaoMessages(id: string, cursor?: string): Promise<DoubaoMessagePage>
  createDoubaoSession(name: string): Promise<DoubaoSession>
  sendDoubao(id: string, text: string): Promise<DoubaoMessage[]>
  interruptDoubao(id: string, messageId: string): Promise<DoubaoMessage[]>
  onDoubaoChange(listener: () => void): () => void
}
