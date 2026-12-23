export type WorkbuddyAgent = 'workbuddy' | 'workbuddy-ai'
export interface WorkbuddyAccountStatus { signedIn: boolean; signingIn: boolean; name: string; expiresAt: number | null; error: string }
export interface WorkbuddyAccountBridge {
  workbuddyAccountStatus(id: WorkbuddyAgent): Promise<WorkbuddyAccountStatus>
  signInWorkbuddyAccount(id: WorkbuddyAgent): Promise<void>
  cancelWorkbuddyAccountSignIn(id: WorkbuddyAgent): Promise<void>
  signOutWorkbuddyAccount(id: WorkbuddyAgent): Promise<void>
  onWorkbuddyAccountChange(listener: () => void): () => void
}
