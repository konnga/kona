import { t } from '@kona/shared/i18n'
import type { ChatItem } from '@kona/shared/protocol'
import type { NativeCurrentWork } from '@kona/shared/native-history'
import type { ConversationQuestionReply } from '@kona/shared/conversation-questions'
import { applyCodexQuestionReplies } from './codex-async-questions'
import { codexHistoryItem } from './codex-presentation'
import { record } from './json-process'
import { conversationProgress } from '@kona/shared/conversation-progress'

interface Checkpoint {
  lastId?: string | undefined
  cursor?: string | undefined
  complete: boolean
  touched: number
  questions: Map<string, ChatItem>
  replies: Map<string, ConversationQuestionReply>
  latestOutput?: ChatItem
  outputIds: Set<string>
  progress: Map<string, ChatItem>
}
// This is a disposable observation cache, not a request registry or a copy of the transcript.
const checkpoints = new Map<string, Checkpoint>()
type Request = (method: string, params: Record<string, unknown>) => Promise<Record<string, any>>

/** Read the current turn independently of the visible transcript page. No resume or prompt. */
export async function readCodexCurrentWork(key: string, threadId: string, turnId: string, latest: ChatItem[], request: Request, turnRunning = false): Promise<NativeCurrentWork> {
  const now = Date.now(), previous = checkpoints.get(key)
  const fresh = previous && now - previous.touched < 300000 ? previous : undefined
  const state: Checkpoint = fresh ? { ...fresh, questions: new Map(fresh.questions), replies: new Map(fresh.replies), progress: new Map(fresh.progress), outputIds: new Set(fresh.outputIds) }
    : { complete: false, touched: now, questions: new Map(), replies: new Map(), progress: new Map(), outputIds: new Set() }
  const work: NativeCurrentWork = { turnId, observedAt: now, coverage: 'partial', questions: [] }
  const visibleTurn = latest.filter(item => item.turnId === turnId)
  const userBoundary = visibleTurn.map(item => item.kind).lastIndexOf('user')
  const visibleCurrent = userBoundary >= 0 ? visibleTurn.slice(userBoundary) : visibleTurn
  const scanned = new Set<string>()
  const observe = (item: ChatItem, ordered = true) => {
    if (item.turnId !== turnId) return
    if (!ordered && scanned.has(item.id)) return
    if (ordered) scanned.add(item.id)
    if (ordered && item.kind === 'user') { state.progress.clear(); state.outputIds.clear(); delete state.latestOutput }
    if (item.questionSet) {
      const old = state.questions.get(item.nativeItemId!)
      state.questions.set(item.nativeItemId!, old?.questionSet?.resolution === 'answered' ? old : item)
    }
    for (const reply of item.questionReplies ?? []) state.replies.set(reply.questionId, reply)
    if (ordered && item.kind === 'assistant' && !item.questionSet && item.text.trim()) {
      state.outputIds.add(item.id)
      // Keep identifiers only. The timeline retrieves the actual contiguous pages,
      // including the actions between replies and the correct older-page cursor.
      if (state.outputIds.size > 6) state.outputIds.delete(state.outputIds.values().next().value!)
    }
    if (item.kind === 'assistant' && !item.questionSet && item.text && (ordered || state.latestOutput?.id === item.id)
      && (state.latestOutput?.id !== item.id || (item.timing?.completedAt ?? 0) >= (state.latestOutput?.timing?.completedAt ?? 0))) state.latestOutput = item
    if (item.kind === 'thinking' || item.kind === 'tool') {
      const old = state.progress.get(item.id)
      if (!old || (item.timing?.completedAt ?? 0) >= (old.timing?.completedAt ?? 0)) {
        // Keep only display facts; command outputs and diffs stay in the transcript reader.
        state.progress.set(item.id, { id: item.id, ...(item.nativeItemId ? { nativeItemId: item.nativeItemId } : {}), sessionId: item.sessionId, runId: item.runId,
          turnId, kind: item.kind, title: item.title.slice(0, 400), text: item.kind === 'thinking' ? item.text.slice(-8000) : '',
          state: item.state, createdAt: item.createdAt, ...(item.timing ? { timing: item.timing } : {}),
          ...(item.tool ? { tool: { phase: 'complete', ...(item.tool.summary ? { summary: item.tool.summary } : {}), ...(item.tool.category ? { category: item.tool.category } : {}) } } : {}) })
      }
      while (state.progress.size > 64) {
        // Preserve the most recent readable reasoning even through long tool-only runs.
        const lastThinking = [...state.progress.values()].reverse().find(value => value.kind === 'thinking' && value.text.trim())?.id
        const discard = [...state.progress.keys()].find(id => id !== lastThinking)!
        state.progress.delete(discard)
      }
    }
    // Never turn an observed historical question into an actionable request.
    if ((item.questionSet || item.questionReplies?.length) && (state.questions.size > 100 || state.replies.size > 3000
      || JSON.stringify([...state.questions.values()]).length + JSON.stringify([...state.replies.values()]).length > 2 * 1024 * 1024)) throw new Error(t('当前轮次问题超过读取上限。'))
  }
  try {
    let cursor: unknown = state.cursor ?? (state.lastId ? { type: 'item', itemId: state.lastId } : undefined)
    const seen = new Set<string>()
    let sawUnfinished = false
    for (let page = 0; page < 20; page++) {
      const raw = await request('thread/items/list', { threadId, turnId, limit: 100, sortDirection: 'asc',
        deferOutput: { commandExecution: true, mcpToolCall: true }, ...(cursor ? { cursor } : {}) })
      if (!Array.isArray(raw.data) || raw.data.length > 100 || raw.nextCursor != null && typeof raw.nextCursor !== 'string') throw new Error(t('当前轮次条目格式不兼容。'))
      for (const entry of raw.data) {
        if (entry.turnId !== turnId || typeof record(entry.item).id !== 'string') throw new Error(t('当前轮次条目身份不一致。'))
        const unfinished = turnRunning && entry.completedAtMs == null
        const item = codexHistoryItem(threadId, turnId, { ...entry.item,
          startedAtMs: entry.startedAtMs ?? entry.item.startedAtMs,
          completedAtMs: entry.completedAtMs ?? entry.item.completedAtMs }, entry.startedAtMs ?? now)
        if (unfinished && (item.kind === 'thinking' || item.kind === 'tool')) {
          item.state = 'running'
          if (item.tool) item.tool.status = 'running'
        }
        observe(item)
        // An item anchor is exclusive. Never advance past a live item: its next
        // text delta or completion can arrive without adding a new item.
        sawUnfinished ||= unfinished
        if (!sawUnfinished) state.lastId = item.nativeItemId
      }
      state.cursor = raw.nextCursor ?? undefined
      state.complete = !state.cursor
      if (state.complete || Date.now() - now > 6000) break
      if (seen.has(state.cursor!)) throw new Error(t('当前轮次分页位置重复。'))
      seen.add(state.cursor!); cursor = state.cursor
    }
    for (const item of visibleCurrent) observe(item, false)
    state.touched = Date.now()
    // A concurrent, newer read owns the checkpoint; older results cannot move its cursor back.
    if (checkpoints.get(key) === previous) {
      checkpoints.delete(key); checkpoints.set(key, state)
      while (checkpoints.size > 16) checkpoints.delete(checkpoints.keys().next().value!)
    }
    work.coverage = state.complete ? 'complete' : 'partial'
  } catch {
    checkpoints.delete(key)
    work.coverage = 'unavailable'
  }
  const replies = [...state.replies.values()]
  work.questions = [...state.questions.values()].map(item => applyCodexQuestionReplies(item, replies))
  const output = state.latestOutput ?? visibleCurrent.slice().reverse().find(item => item.kind === 'assistant' && !item.questionSet && item.text)
  if (output) work.latestOutput = output
  const firstOutput = state.outputIds.values().next().value
  if (firstOutput) work.outputContextStartId = firstOutput
  const progress = [...state.progress.values()]
  const activity = conversationProgress(progress, turnId)
  if (activity) work.latestActivity = activity
  return work
}
