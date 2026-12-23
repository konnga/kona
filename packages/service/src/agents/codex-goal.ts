import { z } from 'zod'
import type { NativeGoal } from '@kona/shared/native-history'
import type { JsonProcess } from './json-process'

const goal = z.object({
  threadId: z.string(), objective: z.string().max(100000),
  status: z.enum(['active', 'paused', 'blocked', 'usageLimited', 'budgetLimited', 'complete']),
  tokenBudget: z.number().nonnegative().nullable(), tokensUsed: z.number().nonnegative(),
  timeUsedSeconds: z.number().nonnegative(), createdAt: z.number(), updatedAt: z.number(),
})

export function codexGoal(value: unknown, threadId: string): NativeGoal | undefined {
  const result = goal.safeParse(value)
  if (result.success && result.data.threadId === threadId) return result.data
}

/** Null confirms a cleared goal. An unavailable method or a foreign response cannot clear it. */
export async function readCodexGoal(process: Pick<JsonProcess, 'request'>, threadId: string): Promise<NativeGoal | null | undefined> {
  try {
    const result = await process.request('thread/goal/get', { threadId }, 'rpc', 3000)
    return result.goal === null ? null : codexGoal(result.goal, threadId)
  } catch { return undefined }
}
