import { t } from '@kona/shared/i18n'
import type { ChatItem } from '@kona/shared/protocol'
import { record, textOf } from './json-process'

type Tool = NonNullable<ChatItem['tool']>
const printed = (value: unknown): string => typeof value === 'string' ? value : JSON.stringify(value ?? null, null, 2)
function contentText(value: unknown): string {
  if (!Array.isArray(value)) return ''
  return value.map(raw => {
    const item = record(raw)
    if (typeof item.text === 'string') return item.text
    if (['image', 'inputImage', 'input_image'].includes(item.type)) return t('[图片]')
    if (['audio', 'inputAudio', 'input_audio'].includes(item.type)) return t('[音频记录]')
    if (typeof record(item.resource).text === 'string') return record(item.resource).text
    if (item.type === 'resource_link' && typeof item.uri === 'string') return [item.name, item.uri].filter(Boolean).join(' · ')
    return printed(item)
  }).join('\n')
}

/** Display an actual command excerpt when Codex cannot classify the action. Never execute or paraphrase it. */
function commandPreview(command: string, actions: Record<string, any>[]): string {
  const inner = actions.find(action => action.type === 'unknown' && typeof action.command === 'string')?.command
  let text = typeof inner === 'string' && inner.trim() ? inner : command
  if (!inner) {
    const shell = text.match(/^(?:\S*\/)?(?:bash|zsh|sh)\s+-(?:lc|c)\s+([\s\S]+)$/)
    if (shell) {
      text = shell[1]!
      if ((text.startsWith("'") && text.endsWith("'")) || (text.startsWith('"') && text.endsWith('"'))) text = text.slice(1, -1)
    }
  }
  const first = text.split(/\r?\n/).find(line => line.trim())?.trim() ?? ''
  return first ? first.slice(0, 120) + (first.length > 120 || text.includes('\n') ? '…' : '') : t('执行命令')
}

/** Only present fields replace earlier facts; empty output is a real result. */
export function acpToolDetails(raw: unknown, previous?: Tool): Tool {
  const value = record(raw), tool: Tool = { ...previous, phase: 'complete' }
  if (typeof value.toolCallId === 'string') tool.id = value.toolCallId
  if (value.rawInput !== undefined) tool.input = JSON.stringify(value.rawInput, null, 2)
  if (value.rawOutput !== undefined) tool.output = JSON.stringify(value.rawOutput, null, 2)
  else if (Array.isArray(value.content) && value.content.length) tool.output = textOf(value.content.map((part: unknown) => record(part).content ?? part))
  if (Array.isArray(value.locations)) tool.files = value.locations.flatMap((location: unknown) => typeof record(location).path === 'string' ? [{ path: record(location).path as string }] : []).slice(0, 100)
  if (Array.isArray(value.content)) {
    const diffs = value.content.filter((part: unknown) => record(part).type === 'diff' && typeof record(part).path === 'string').map((part: unknown) => ({ path: record(part).path as string }))
    if (diffs.length) tool.files = [...new Map([...(tool.files ?? []), ...diffs].map(file => [file.path, file])).values()].slice(0, 100)
  }
  if (value.status !== undefined) tool.status = value.status === 'completed' ? 'done' : value.status === 'failed' ? 'error' : value.status === 'cancelled' ? 'cancelled' : 'running'
  return tool
}

export function codexToolDetails(raw: unknown, previous?: Tool): Tool {
  const value = record(raw), tool: Tool = { ...previous, phase: 'complete' }
  if (typeof value.id === 'string') tool.id = value.id
  if (value.type === 'commandExecution') {
    if (value.command !== undefined) tool.input = String(value.command)
    if (typeof value.aggregatedOutput === 'string') tool.output = value.aggregatedOutput
    if (Number.isSafeInteger(value.exitCode)) tool.exitCode = value.exitCode
  } else if (value.type === 'fileChange') {
    if (value.changes !== undefined) tool.output = printed(value.changes)
    if (Array.isArray(value.changes)) tool.files = value.changes.flatMap((raw: unknown) => {
      const change = record(raw), kind = record(change.kind).type
      return typeof change.path === 'string' ? [{ path: change.path, ...(['add', 'update', 'delete'].includes(kind) ? { change: kind as 'add' | 'update' | 'delete' } : {}) }] : []
    }).slice(0, 100)
  } else {
    if (value.arguments !== undefined) tool.input = printed(value.arguments)
    if (value.result != null) tool.output = contentText(record(value.result).content) || printed(value.result)
    if (Array.isArray(value.contentItems)) tool.output = contentText(value.contentItems)
    if (value.error != null) tool.output = printed(value.error)
  }
  if (typeof value.durationMs === 'number' && value.durationMs >= 0) tool.durationMs = value.durationMs
  if (typeof value.cwd === 'string') tool.cwd = value.cwd
  if (value.type === 'commandExecution') {
    tool.category = 'command'
    const actions = Array.isArray(value.commandActions) ? value.commandActions.map(record) : []
    if (actions.length) tool.commandActions = [...new Set(actions.map(({ type }) => {
      if (type === 'read' || type === 'listFiles' || type === 'search') return type as 'read' | 'listFiles' | 'search'
      return 'unknown' as const
    }))]
    const labels = actions.flatMap(action => {
      if (action.type === 'read' && typeof action.name === 'string') return [t('读取 {0}', { 0: action.name })]
      if (action.type === 'listFiles') return [typeof action.path === 'string' ? t('浏览 {0}', { 0: action.path }) : t('浏览文件')]
      if (action.type === 'search') return [typeof action.query === 'string' ? t('搜索 {0}', { 0: action.query }) : t('搜索文件')]
      return []
    })
    if (labels.length) tool.summary = [...new Set(labels)].slice(0, 3).join(' · ') + (labels.length > 3 ? t(' 等 {0} 项', { 0: labels.length }) : '')
    else if (typeof value.command === 'string') tool.summary = commandPreview(value.command, actions)
  } else if (value.type === 'fileChange') {
    tool.category = 'file'
    if (Array.isArray(value.changes)) {
      tool.diffs = value.changes.flatMap((raw: unknown) => {
        const entry = record(raw), change = record(entry.kind).type
        if (typeof entry.path !== 'string' || typeof entry.diff !== 'string') return []
        return [{ path: entry.path, diff: entry.diff, ...(['add', 'update', 'delete'].includes(change) ? { change } : {}) }]
      }).slice(0, 100)
      tool.summary = tool.files?.length === 1 ? t('修改 {0}', { 0: tool.files[0]!.path.split('/').at(-1) }) : t('修改 {0} 个文件', { 0: tool.files?.length ?? 0 })
    }
  } else {
    tool.category = value.type === 'mcpToolCall' ? 'mcp' : 'function'
    const args = record(value.arguments)
    const label = typeof args.title === 'string' ? args.title : typeof args.description === 'string' ? args.description : null
    if (label && label.length <= 160 && !label.includes('\n')) tool.summary = label
  }
  if (value.status !== undefined) tool.status = ['failed', 'error'].includes(value.status) ? 'error' : value.status === 'declined' ? 'denied' : ['cancelled', 'interrupted'].includes(value.status) ? 'cancelled' : ['completed', 'success'].includes(value.status) ? 'done' : 'running'
  if (tool.exitCode !== undefined && tool.exitCode !== 0 || value.error != null || value.success === false || record(value.result).isError === true) tool.status = 'error'
  return tool
}

export function toolItemState(tool: Tool, fallback: ChatItem['state']): ChatItem['state'] {
  if (tool.status === 'error' || tool.status === 'denied' || tool.status === 'cancelled') return 'error'
  if (tool.status === 'done') return 'done'
  if (tool.status === 'running') return 'running'
  return fallback
}
