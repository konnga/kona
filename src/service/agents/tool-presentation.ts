import type { ChatItem } from '../../shared/protocol'
import { record, textOf } from './json-process'

type Tool = NonNullable<ChatItem['tool']>
const printed = (value: unknown): string => typeof value === 'string' ? value : JSON.stringify(value ?? null, null, 2)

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
    if (value.aggregatedOutput !== undefined) tool.output = String(value.aggregatedOutput)
    if (Number.isSafeInteger(value.exitCode)) tool.exitCode = value.exitCode
  } else if (value.type === 'fileChange') {
    if (value.changes !== undefined) tool.output = printed(value.changes)
    if (Array.isArray(value.changes)) tool.files = value.changes.flatMap((raw: unknown) => {
      const change = record(raw), kind = record(change.kind).type
      return typeof change.path === 'string' ? [{ path: change.path, ...(['add', 'update', 'delete'].includes(kind) ? { change: kind as 'add' | 'update' | 'delete' } : {}) }] : []
    }).slice(0, 100)
  } else {
    if (value.arguments !== undefined) tool.input = printed(value.arguments)
    if (value.result !== undefined) tool.output = textOf(record(value.result).content) || printed(value.result)
    if (value.contentItems !== undefined) tool.output = textOf(value.contentItems)
    if (value.error != null) tool.output = printed(value.error)
  }
  if (value.status !== undefined) tool.status = ['failed', 'error'].includes(value.status) ? 'error' : value.status === 'declined' ? 'denied' : ['cancelled', 'interrupted'].includes(value.status) ? 'cancelled' : ['completed', 'success'].includes(value.status) ? 'done' : 'running'
  if (tool.exitCode !== undefined && tool.exitCode !== 0 || value.error != null || value.success === false) tool.status = 'error'
  return tool
}

export function toolItemState(tool: Tool, fallback: ChatItem['state']): ChatItem['state'] {
  if (tool.status === 'error' || tool.status === 'denied' || tool.status === 'cancelled') return 'error'
  if (tool.status === 'done') return 'done'
  if (tool.status === 'running') return 'running'
  return fallback
}
