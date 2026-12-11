import type { ChatItem } from '../../shared/protocol'
import type { RunFileChangeSummary } from '../../shared/run-results'
import { conversationWorkspacePath } from './conversation-workspace'
import { unifiedDiffLineCounts } from './diff-review'
import type { ChangeFile } from './change-workspace'

type LineCounts = { additions: number; deletions: number }
type FileChange = RunFileChangeSummary['files'][number]['change']

interface TurnChangeFile {
  path: string
  target: string | null
  change: FileChange
  counts?: LineCounts | undefined
}

export interface TurnFileChanges {
  total: number
  files: TurnChangeFile[]
  counts?: LineCounts | undefined
  observed: boolean
  partial: boolean
}

const nativeKinds = { add: 'added', update: 'modified', delete: 'deleted' } as const

function addCounts(left: LineCounts, right: LineCounts): LineCounts {
  return { additions: left.additions + right.additions, deletions: left.deletions + right.deletions }
}

export function turnFileChanges(item: ChatItem, records: readonly ChatItem[], cwd?: string): TurnFileChanges | undefined {
  if (!item.turn) return
  const saved = item.turn.fileChanges
  const edited = new Map<string, TurnChangeFile>()
  const seen = new Set<string>()
  let complete = !item.turn.partial
  const targetFor = (path: string) => cwd === undefined ? null : conversationWorkspacePath(path, cwd)
  for (const record of records) {
    const tool = record.tool
    if (record.nativeType !== 'fileChange' || record.state !== 'done' || tool?.phase !== 'complete' || (tool.status && tool.status !== 'done') || seen.has(record.id)) continue
    seen.add(record.id)
    const files = tool.files ?? tool.diffs
    if (!files) { complete = false; continue }
    const patches = new Map(tool.diffs?.map(diff => [diff.path, diff.diff]))
    for (const file of files) {
      const target = targetFor(file.path), path = target ?? file.path
      if (!path) continue
      const previous = edited.get(path)
      const counts = tool.outputDeferred ? undefined : unifiedDiffLineCounts(patches.get(file.path) ?? '')
      const change = file.change ? nativeKinds[file.change] : 'reported'
      edited.set(path, {
        path, target, change, counts: previous ? previous.counts && counts && addCounts(previous.counts, counts) : counts,
      })
    }
  }
  const files = saved ? saved.files.map(file => {
    const target = targetFor(file.path)
    return { ...file, target, counts: edited.get(target ?? file.path)?.counts }
  }) : [...edited.values()]
  if (!files.length) return
  const total = saved?.total ?? edited.size
  const counts = complete && total === files.length && files.every(file => file.counts)
    ? files.reduce((counts, file) => addCounts(counts, file.counts!), { additions: 0, deletions: 0 })
    : undefined
  return { total, files, counts, observed: !!saved, partial: !saved && !complete }
}

export interface RecordedChangeFile extends ChangeFile { patches: string[] }

export function recentTurnChanges(items: readonly ChatItem[], cwd: string): RecordedChangeFile[] {
  const end = [...items].reverse().find(item => item.presentation === 'turn-end' && item.turn)
  if (!end || end.turn?.partial || end.turn?.status === 'unknown') return []
  const files = new Map<string, RecordedChangeFile>(), seen = new Set<string>()
  for (const item of items) {
    const tool = item.tool
    if (item.sessionId !== end.sessionId || (item.turnId ?? item.runId) !== (end.turnId ?? end.runId)
      || item.nativeType !== 'fileChange' || item.state !== 'done' || tool?.phase !== 'complete'
      || (tool.status && tool.status !== 'done') || seen.has(item.id)) continue
    seen.add(item.id)
    if (tool.outputDeferred || !tool.diffs?.length || tool.files?.some(file => !tool.diffs?.some(diff => diff.path === file.path && diff.diff))) return []
    for (const diff of tool.diffs) {
      const path = conversationWorkspacePath(diff.path, cwd)
      if (!path || !diff.diff) return []
      const previous = files.get(path), counts = unifiedDiffLineCounts(diff.diff)
      const totals = previous ? previous.stats && counts && addCounts(previous.stats, counts) : counts
      const status = diff.change === 'add' ? 'A' : diff.change === 'delete' ? 'D' : 'M'
      files.set(path, { path, status, stats: totals ? { ...totals, binary: false } : undefined, patches: [...previous?.patches ?? [], diff.diff] })
    }
  }
  const saved = end.turn?.fileChanges
  if (saved && (saved.total !== files.size || saved.files.some(file => !files.has(file.path)))) return []
  return [...files.values()]
}
