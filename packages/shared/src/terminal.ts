export const GLOBAL_TERMINAL_SESSION_ID = 'global'
export interface TerminalInfo {
  id: string; sessionId: string; cwd: string; shell: string; cols: number; rows: number
  state: 'running' | 'closing' | 'exited'; exitCode: number | null; createdAt: number
}
export interface TerminalFrame { terminal: TerminalInfo; sequence: number; reset: boolean; data: string }
export interface TerminalStreamEvent {
  sessionId: string
  terminalId: string
  sequence: number
  data: string
  terminal?: TerminalInfo
}
export interface TerminalBridge {
  terminals(sessionId?: string): Promise<TerminalInfo[]>
  openTerminal(sessionId: string, requestId: string, cols: number, rows: number): Promise<TerminalInfo>
  readTerminal(sessionId: string, terminalId: string, after?: number): Promise<TerminalFrame>
  writeTerminal(sessionId: string, terminalId: string, inputId: string, data: string): Promise<void>
  resizeTerminal(sessionId: string, terminalId: string, cols: number, rows: number): Promise<void>
  closeTerminal(sessionId: string, terminalId: string): Promise<void>
  onTerminalData?(listener: (event: TerminalStreamEvent) => void): () => void
}
