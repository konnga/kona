import { t } from '@kona/shared/i18n'
import { setTimeout as delay } from 'node:timers/promises'
import { codexResumeMessages, type CodexResumeBlock } from '@kona/shared/codex-resume'
import { record, type Frame } from './json-process'

export class CodexResumeBlocked extends Error {
  constructor(readonly reason: CodexResumeBlock, cause?: unknown) {
    super(codexResumeMessages[reason], { cause })
  }
}

// Only a rejected resume for this exact thread can be retried. Never replay turn/start.
function rejection(error: unknown, id: string): CodexResumeBlock | undefined {
  if (!(error instanceof Error)) return
  let rpc: Frame
  try { rpc = record(JSON.parse(error.message)) } catch { return }
  if (rpc.code !== -32600 || typeof rpc.message !== 'string') return
  const match = /\bthread (\S+) (already has an active writer|is closing)\b/i.exec(rpc.message)
  if (match?.[1] === id) return match[2]!.toLowerCase() === 'is closing' ? 'closing' : 'occupied'
}

export async function resumeCodexThread(id: string, request: () => Promise<Frame>, stopped: () => boolean): Promise<Frame> {
  for (let attempt = 0; ; attempt++) {
    if (stopped()) throw new Error(t('已停止恢复 Codex 会话。'))
    try { return await request() }
    catch (error) {
      const reason = rejection(error, id)
      if (!reason) throw error
      if (attempt || stopped()) throw new CodexResumeBlocked(reason, error)
      await delay(500)
    }
  }
}
