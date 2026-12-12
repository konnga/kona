import type { ChatItem } from '../../shared/protocol'
import { isBrowserCompletion } from '../../shared/conversation-trail'
export { conversationIdentity } from '../../shared/conversation-trail'

export interface ConversationRow { id: string; item: ChatItem; records: ChatItem[] }
export type ConversationUnit = ConversationRow | { id: string; process: ConversationRow[]; calls: number }
export type ConversationEntry = ConversationUnit | { id: string; turn: ChatItem; work: ConversationUnit[]; visible: ConversationUnit[]; calls: number }

export function conversationSearchText(item: ChatItem): string {
  return [item.title, item.text, item.tool?.input, item.tool?.output].filter(Boolean).join('\n')
}

/** Pair only within adjacent work in the same session/turn; never move output across prose or requests. */
function workRows(items: readonly ChatItem[]): ConversationRow[] {
  const rows: ConversationRow[] = []
  const pending = new Map<string, ConversationRow[]>()
  for (const item of items) {
    const tool = item.tool
    const call = item.kind === 'tool' && tool?.phase === 'result' && tool.id ? pending.get(tool.id)?.shift() : undefined
    if (call) {
      call.records.push(item)
      call.item = {
        ...call.item,
        state: item.state,
        tool: {
          ...call.item.tool!,
          ...(item.tool?.status ? { status: item.tool.status } : {}),
          ...(item.tool?.diffs?.length ? { diffs: item.tool.diffs } : {}),
          ...(item.tool?.links?.length ? { links: [...(call.item.tool?.links ?? []), ...item.tool.links] } : {}),
        },
      }
      continue
    }
    const row = { id: item.id, item, records: [item] }
    rows.push(row)
    if (item.kind === 'tool' && tool?.phase === 'call' && tool.id) {
      const queue = pending.get(tool.id) ?? []
      queue.push(row); pending.set(tool.id, queue)
    }
  }
  return rows
}

function conversationUnits(items: readonly ChatItem[], ungrouped: boolean, liveTurnId?: string): ConversationUnit[] {
  if (ungrouped) return items.map(item => ({ id: item.id, item, records: [item] }))
  const entries: ConversationUnit[] = []
  let work: ChatItem[] = [], scope = ''
  function flush() {
    let finished: ConversationRow[] = []
    function settle() {
      if (finished.length > 1) entries.push({ id: finished[0]!.id, process: finished, calls: finished.filter(row => row.item.kind === 'tool' && row.item.tool?.phase !== 'result').length })
      else if (finished[0]) entries.push(finished[0])
      finished = []
    }
    for (const row of workRows(work)) {
      // Keep the public replies in view while a Codex turn runs. Its grouped
      // actions show a failure count; the full error stays in the disclosure.
      const liveFailure = liveTurnId && row.item.turnId === liveTurnId && row.item.nativeType && row.item.kind === 'tool' && row.item.state === 'error'
      if ((row.item.state === 'done' || liveFailure) && row.item.tool?.phase !== 'result') finished.push(row)
      else { settle(); entries.push(row) }
    }
    settle(); work = []
  }
  for (const item of items) {
    // Codex UI directives are metadata; the explicit record view still exposes the original event.
    if (isBrowserCompletion(item)) continue
    const nextScope = JSON.stringify([item.sessionId, item.turnId || item.runId])
    if (scope !== nextScope) { flush(); scope = nextScope }
    if (item.kind === 'tool' || item.kind === 'thinking') work.push(item)
    else { flush(); entries.push({ id: item.id, item, records: [item] }) }
  }
  flush()
  return entries
}

/** Whole-turn folding requires an explicit terminal marker; incomplete/imported fragments stay local. */
export function conversationEntries(items: readonly ChatItem[], ungrouped = false, liveTurnId?: string): ConversationEntry[] {
  const units = conversationUnits(items, ungrouped, liveTurnId)
  if (ungrouped) return units
  const out: ConversationEntry[] = []
  let body: ConversationUnit[] = [], scope = ''
  const rowOf = (entry: ConversationUnit) => 'process' in entry ? entry.process[0]!.item : entry.item
  for (const entry of units) {
    const item = rowOf(entry), next = JSON.stringify([item.sessionId, item.runId || item.turnId])
    if (next !== scope || item.kind === 'user') { out.push(...body); body = []; scope = next }
    if (item.kind === 'user') { out.push(entry); continue }
    if (!item.turn || !item.runId && !item.turnId) { body.push(entry); continue }
    if (item.turn.status !== 'completed') { out.push(...body, entry); body = []; continue }
    let answer = body.length
    const explicitFinal = body.findIndex(unit => 'item' in unit && unit.item.messagePhase === 'final_answer')
    if (explicitFinal >= 0) answer = explicitFinal
    else while (answer > 0 && 'item' in body[answer - 1]! && rowOf(body[answer - 1]!).kind === 'assistant' && rowOf(body[answer - 1]!).state === 'done') answer--
    const work: ConversationUnit[] = [], visible: ConversationUnit[] = []
    for (const [index, unit] of body.entries()) {
      const row = rowOf(unit)
      const nativeProcess = !!row.nativeType && (row.presentation === 'image' || !!row.details) && row.state !== 'running' && row.nativeType !== 'subAgent'
      const foldable = !row.questionSet && index < answer && ('process' in unit || nativeProcess || ['tool', 'thinking', 'assistant'].includes(row.kind) && (row.state === 'done' || row.kind === 'tool' && row.state === 'error') && row.tool?.phase !== 'result')
      ;(foldable ? work : visible).push(unit)
    }
    if (work.length || item.turn.fileChanges || body.some(unit => rowOf(unit).nativeType === 'fileChange')) {
      out.push({ id: `turn:${item.id}`, turn: item, work, visible, calls: work.reduce((total, unit) => total + ('process' in unit ? unit.calls : unit.item.kind === 'tool' ? 1 : 0), 0) })
    }
    else out.push(...body, entry)
    body = []
  }
  out.push(...body)
  return out
}
