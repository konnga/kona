import type { OutputSample, SessionContext, SessionTokens, SessionUsage, SessionUsageUpdate } from '@kona/shared/session-metrics'
import { record } from './agents/json-process'
export const emptySessionUsage = (): SessionUsage => ({ tokens: null, context: null, scope: 'observed', updatedAt: null })
export const count = (value: unknown): number | null => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
function sum(...values: number[]): number | null { return count(values.reduce((a, b) => a + b, 0)) }
export function tokens(input: unknown, output: unknown, cacheRead?: unknown, cacheWrite?: unknown, disjoint = false, total?: unknown): SessionTokens | null {
  const i = count(input), o = count(output), r = count(cacheRead), w = count(cacheWrite)
  if (i === null || o === null) return null
  const allInput = disjoint ? sum(i, r ?? 0, w ?? 0) : i
  if (allInput === null || !disjoint && (r ?? 0) + (w ?? 0) > allInput) return null
  const all = sum(allInput, o)
  if (all === null || total !== undefined && count(total) !== all) return null
  return { input: allInput, output: o, total: all, cacheRead: r, cacheWrite: w }
}
export function context(used: unknown, limit: unknown, basis: SessionContext['basis']): SessionContext | null {
  const u = count(used), l = count(limit)
  return u === null ? null : { used: u, limit: l && l > 0 ? l : null, basis }
}
export function codexUsage(raw: unknown): SessionUsageUpdate {
  const value = record(raw), total = record(value.total), last = record(value.last)
  const t = tokens(total.inputTokens, total.outputTokens, total.cachedInputTokens, total.cacheWriteInputTokens, false, total.totalTokens)
  const c = context(last.totalTokens, value.modelContextWindow, 'agent')
  return { ...(t ? { tokens: t, scope: 'session' as const } : {}), ...(c ? { context: c } : {}) }
}
export function inferClaudeContextLimit(model: unknown, requestedModel?: unknown): number | null {
  const candidates = [requestedModel, model].filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
  if (candidates.some(id => /\[1m\]/i.test(id))) return 1_000_000
  if (candidates.some(id => /^(?:(?:us|eu|global|apac)\.)?(?:anthropic\.)?claude-(?:3|sonnet|opus|haiku|fable)/i.test(id.trim()))) return 200_000
  return null
}
export function claudeTokens(raw: unknown): SessionTokens | null {
  const value = record(raw)
  return tokens(value.input_tokens, value.output_tokens, value.cache_read_input_tokens, value.cache_creation_input_tokens, true)
}
export function claudeModelTokens(raw: unknown): SessionTokens | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const values = Object.values(raw); if (!values.length || values.length > 100) return null
  let input = 0, output = 0, read = 0, write = 0
  for (const entry of values) {
    const v = record(entry), t = tokens(v.inputTokens, v.outputTokens, v.cacheReadInputTokens, v.cacheCreationInputTokens, true)
    if (!t) return null
    input += t.input; output += t.output; read += t.cacheRead ?? 0; write += t.cacheWrite ?? 0
  }
  return tokens(input, output, read, write)
}
export function piTokens(raw: unknown): SessionTokens | null {
  const value = record(raw)
  return tokens(value.input, value.output, value.cacheRead, value.cacheWrite, true, value.totalTokens)
}
export function acpTokens(raw: unknown): SessionTokens | null {
  const value = record(raw)
  const input = value.inputTokens ?? value.input_tokens
  const output = value.outputTokens ?? value.output_tokens
  const cacheRead = value.cachedReadTokens ?? value.cacheReadTokens ?? value.cache_read_input_tokens
  const cacheWrite = value.cachedWriteTokens ?? value.cacheWriteTokens ?? value.cache_creation_input_tokens
  const total = value.totalTokens ?? value.total_tokens
  return tokens(input, output, cacheRead, cacheWrite, true, total)
    ?? tokens(input, output, cacheRead, cacheWrite, false, total)
}
export function outputSample(output: unknown, durationMs: unknown): OutputSample | undefined {
  const n = count(output), ms = count(durationMs)
  return n && ms ? { output: n, durationMs: ms } : undefined
}
export function addOutputSample(previous: OutputSample | undefined, sample: OutputSample): OutputSample {
  return outputSample((previous?.output ?? 0) + sample.output, (previous?.durationMs ?? 0) + sample.durationMs) ?? previous ?? sample
}
export function mergeUsage(previous: SessionUsage, update: SessionUsageUpdate, now = Date.now()): SessionUsage {
  // Independently validate native fields; a malformed optional metric never fails an Agent turn.
  const t = update.tokens && tokens(update.tokens.input, update.tokens.output, update.tokens.cacheRead, update.tokens.cacheWrite, false, update.tokens.total)
  const c = update.context && context(update.context.used, update.context.limit, update.context.basis === 'last-input' ? 'last-input' : 'agent')
  const decode = outputSample(update.decode?.output, update.decode?.durationMs)
  if (!t && !c && !decode) return previous
  return { ...(decode || previous.decode ? { decode: decode ?? previous.decode } : {}), tokens: t ?? previous.tokens, context: c ?? previous.context, scope: t ? update.scope === 'session' ? 'session' : 'observed' : previous.scope, updatedAt: now }
}

/** Difference two cumulative snapshots only when both belong to the same live process. */
export function tokenDifference(current: SessionTokens, baseline: SessionTokens): SessionTokens | null {
  const input = current.input - baseline.input, output = current.output - baseline.output
  const read = current.cacheRead === null || baseline.cacheRead === null ? null : current.cacheRead - baseline.cacheRead
  const write = current.cacheWrite === null || baseline.cacheWrite === null ? null : current.cacheWrite - baseline.cacheWrite
  if (input < 0 || output < 0 || read !== null && read < 0 || write !== null && write < 0) return null
  return tokens(input, output, read, write, false, current.total - baseline.total)
}
export function sumTokens(values: readonly SessionTokens[]): SessionTokens | null {
  if (!values.length) return null
  const sumField = (field: 'cacheRead' | 'cacheWrite') => values.some(value => value[field] === null) ? null : values.reduce((total, value) => total + value[field]!, 0)
  return tokens(values.reduce((n, value) => n + value.input, 0), values.reduce((n, value) => n + value.output, 0), sumField('cacheRead'), sumField('cacheWrite'))
}
