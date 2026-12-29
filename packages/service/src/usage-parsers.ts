import { t } from '@kona/shared/i18n'
import { createHash } from 'node:crypto'
import { isAbsolute } from 'node:path'
import type { UsageFact, UsageFile } from '@kona/shared/usage-dashboard'
import type { SessionTokens } from '@kona/shared/session-metrics'
import { count, tokens, tokenDifference } from './session-usage'

export type UsageAgent = 'codex' | 'claude' | 'pi' | 'dsh' | 'workbuddy' | 'workbuddy-ai' | 'zcode' | 'antigravity'
export const USAGE_PARSER_VERSION = 8

const ANTIGRAVITY_MODEL_ALIASES: Readonly<Record<string, string>> = {
  'gemini-neon': 'gemini-4-neon',
  'gemini-carbon': 'gemini-4-carbon',
  'gemini-hydrogen': 'gemini-4-hydrogen',
}

/**
 * Normalize Antigravity model labels without discarding non-effort variant names
 * such as Orchestrator (Neon) or Orchestrator (Carbon).
 */
export function normalizeAntigravityModel(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/\(\s*(?:thinking|xhigh|high|medium|low|fast)(?:\s*,\s*(?:thinking|xhigh|high|medium|low|fast))*\s*\)/g, '')
    .replace(/\b(?:thinking|xhigh|high|medium|low|fast|tiered)\b/g, '')
    .trim()
    .replace(/[^a-z0-9.]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return Object.hasOwn(ANTIGRAVITY_MODEL_ALIASES, slug) ? ANTIGRAVITY_MODEL_ALIASES[slug]! : slug
}
export const usageHash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const object = (value: any): Record<string, any> => value && typeof value === 'object' && !Array.isArray(value) ? value : {}
const name = (value: unknown): string | null => typeof value === 'string' && value.length > 0 && value.length <= 500 && !/[\p{Cc}\p{Cf}]/u.test(value) ? value : null
function timestamp(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) : NaN
  return Number.isSafeInteger(n) && n > 0 && n < Date.now() + 86400000 ? n : null
}
function nativeTokens(value: any, agent: UsageAgent): SessionTokens | null {
  const u = object(value)
  const numericKeys = agent === 'codex' || agent === 'claude'
    ? ['input_tokens', 'output_tokens', 'cached_input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens', 'cache_write_input_tokens', 'total_tokens']
    : agent === 'pi' ? ['input', 'output', 'cacheRead', 'cacheWrite', 'totalTokens'] : ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'totalTokens']
  if (numericKeys.some(key => u[key] !== undefined && count(u[key]) === null)) return null
  if (agent === 'codex') return tokens(u.input_tokens, u.output_tokens, u.cached_input_tokens ?? u.cache_read_input_tokens ?? 0, u.cache_creation_input_tokens ?? u.cache_write_input_tokens ?? 0, false, u.total_tokens)
  if (agent === 'claude') {
    const c = object(u.cache_creation)
    const write = u.cache_creation_input_tokens ?? (typeof c.ephemeral_5m_input_tokens === 'number' && typeof c.ephemeral_1h_input_tokens === 'number' ? c.ephemeral_5m_input_tokens + c.ephemeral_1h_input_tokens : 0)
    return tokens(u.input_tokens, u.output_tokens, u.cache_read_input_tokens ?? 0, write, true)
  }
  if (agent === 'pi') return tokens(u.input, u.output, u.cacheRead ?? 0, u.cacheWrite ?? 0, true, u.totalTokens)
  return tokens(u.inputTokens, u.outputTokens, u.cacheReadTokens ?? 0, u.cacheWriteTokens ?? 0, true, u.totalTokens)
}

/** Feed complete JSON records; no message text is retained. Replaying a file replaces facts, never adds them. */
export class UsageParser {
  private nativeId = ''
  private cwd = ''
  private parentId: string | null = null
  private model: string | null = null
  private previous: SessionTokens | null = null
  private facts = new Map<string, UsageFact>()
  private issues = new Set<string>()
  private records = 0
  private contextTokens = 0
  private previousContext = 0
  private nativeTotal = 0
  constructor(private agent: UsageAgent, seed?: { nativeId: string; cwd: string; model?: string }, previous?: UsageFile, state?: Record<string, unknown>) {
    this.nativeId = previous?.nativeId ?? seed?.nativeId ?? ''; this.cwd = previous?.cwd ?? seed?.cwd ?? ''
    this.parentId = previous?.parentId ?? null
    this.nativeTotal = previous?.nativeTotal ?? 0
    this.facts = new Map(previous?.facts.map(fact => [fact.id, fact]) ?? [])
    this.issues = new Set(previous?.issues ?? [])
    this.model = name(state?.model) ?? name(seed?.model)
    this.previous = state?.previous as SessionTokens | null ?? null
    this.contextTokens = Number(state?.contextTokens) || 0; this.previousContext = Number(state?.previousContext) || 0
  }
  checkpoint() { return { model: this.model, previous: this.previous, contextTokens: this.contextTokens, previousContext: this.previousContext } }
  issue(message: string) { this.issues.add(message) }
  line(line: string) {
    if (!line.trim()) return
    if (++this.records > 2000000) throw new Error(t('记录条数超过读取上限'))
    let v: Record<string, any>
    try { v = object(JSON.parse(line)) } catch { this.issues.add(t('存在未完成或损坏的记录')); return }
    if (this.agent === 'antigravity') {
      // Newer Antigravity transcripts record native per-turn model and token fields
      // (with input_tokens excluding cache_read_tokens). Older transcripts expose
      // only text, so keep the explicit estimate as a fallback without retaining text.
      const estimate = (value: unknown) => {
        const text = typeof value === 'string' ? value : value == null ? '' : JSON.stringify(value)
        let cjk = 0, other = 0
        for (const ch of text) { const n = ch.codePointAt(0)!; if (n >= 0x3400 && n <= 0x9fff || n >= 0x3040 && n <= 0x30ff) cjk++; else other++ }
        return cjk + Math.ceil(other / 4)
      }
      if (v.type === 'USER_SETTINGS_CHANGE' || v.type === 'USER_INPUT') {
        const selected = typeof v.content === 'string' ? /changed setting `Model Selection` from .*? to ([^`\n]+?)\.(?:\s+|$)/i.exec(v.content)?.[1] ?? /(?:model|模型)\s*[:=]\s*([^\n]+)/i.exec(v.content)?.[1] : null
        if (selected) this.model = normalizeAntigravityModel(selected)
      }
      const amount = estimate(v.content) + (v.type === 'PLANNER_RESPONSE' ? estimate(v.tool_calls) : 0)
      if (v.type === 'PLANNER_RESPONSE') {
        const at = timestamp(v.created_at)
        const rawModel = name(v.model)
        const eventModel = rawModel && !/^MODEL_PLACEHOLDER_/i.test(rawModel) ? normalizeAntigravityModel(rawModel) : null
        if (eventModel) this.model = eventModel
        const model = eventModel ?? this.model
        const hasNative = v.input_tokens !== undefined || v.output_tokens !== undefined || v.cache_read_tokens !== undefined || v.cache_write_tokens !== undefined
        if (hasNative) {
          const measured = tokens(v.input_tokens ?? 0, v.output_tokens ?? 0, v.cache_read_tokens ?? 0, v.cache_write_tokens ?? 0, true)
          const id = typeof v.step_index === 'number' && Number.isSafeInteger(v.step_index)
            ? usageHash([this.nativeId, 'step', v.step_index])
            : usageHash([this.nativeId, at, 'native', measured?.total ?? 0, this.records])
          if (at && measured && measured.total > 0) {
            this.add({ id, nativeId: this.nativeId, at, model, tokens: measured, requests: 1, singleRequest: true })
          }
        } else {
          const reasoning = estimate(v.thinking)
          if (at) this.add({ id: usageHash([this.nativeId, at, amount, this.contextTokens]), nativeId: this.nativeId, at, model, tokens: tokens(Math.max(0, this.contextTokens - this.previousContext), amount + reasoning, 0, 0), reasoning, requests: 1, estimated: true })
        }
        this.previousContext = this.contextTokens
      }
      this.contextTokens += amount
      return
    }
    if (this.agent === 'workbuddy' || this.agent === 'workbuddy-ai') {
      this.nativeId ||= name(v.sessionId) ?? ''
      this.cwd ||= name(v.cwd) ?? ''
      const provider = object(v.providerData), raw = object(provider.rawUsage)
      if (!provider.rawUsage) return
      const at = timestamp(typeof v.timestamp === 'string' && /^\d+$/.test(v.timestamp) ? Number(v.timestamp) : v.timestamp)
      const id = name(v.id) ?? name(provider.messageId)
      if (!at || !id || !this.nativeId) { this.issues.add(t('部分用量缺少时间或消息标识')); return }
      const read = Math.max(count(raw.cache_read_input_tokens) ?? 0, count(object(raw.prompt_tokens_details).cached_tokens) ?? 0, count(raw.prompt_cache_hit_tokens) ?? 0)
      const measured = tokens(raw.prompt_tokens, raw.completion_tokens, read, raw.cache_creation_input_tokens ?? 0)
      const reasoning = count(object(raw.completion_tokens_details).reasoning_tokens)
      this.add({ id: usageHash([this.nativeId, id]), nativeId: this.nativeId, at, model: name(provider.model) ?? name(provider.requestModelId) ?? name(v.model), tokens: measured, requests: 1, singleRequest: true, ...(reasoning !== null ? { reasoning } : {}) }); return
    }
    if (this.agent === 'codex') {
      const p = object(v.payload)
      if (v.type === 'session_meta') { this.nativeId = name(p.id) ?? ''; this.cwd = name(p.cwd) ?? ''; this.parentId = name(p.forked_from_id); return }
      if (v.type === 'turn_context') { this.model = name(p.model); return }
      if (v.type !== 'event_msg' || p.type !== 'token_count' || !p.info) return
      const info = object(p.info), total = nativeTokens(info.total_token_usage, 'codex')
      const at = timestamp(v.timestamp)
      if (!at || !this.nativeId) { this.issues.add(t('部分用量缺少时间或会话标识')); return }
      if (!total) { this.issues.add(t('部分累计用量无法识别')); return }
      this.nativeTotal = Math.max(this.nativeTotal, total.total)
      if (this.previous && usageHash(total) === usageHash(this.previous)) return
      const last = nativeTokens(info.last_token_usage, 'codex')
      // Native last_token_usage is the per-call fact. A cumulative counter can be
      // rebased during compaction/resume, so use its difference only as a fallback.
      const delta = last ?? (this.previous ? tokenDifference(total, this.previous) : total)
      this.previous = total
      const singleRequest = !!last
      const signature = usageHash([at, total])
      this.add({ id: usageHash([this.nativeId, signature]), nativeId: this.nativeId, at, model: singleRequest ? name(info.model) ?? this.model : null, tokens: delta, requests: singleRequest ? 1 : null, singleRequest, signature })
      return
    }
    if (this.agent === 'pi' && v.type === 'session') {
      if (typeof v.version === 'number' && v.version > 3) throw new Error(t('Pi 会话版本暂不支持'))
      this.nativeId = name(v.id) ?? ''; this.cwd = name(v.cwd) ?? ''; return
    }
    if (this.agent === 'dsh' && typeof v.cwd === 'string' && typeof v.id === 'string' && (v.type === 'session' || !v.type)) { this.nativeId = name(v.id) ?? ''; this.cwd = name(v.cwd) ?? ''; return }
    if (this.agent === 'claude') {
      this.nativeId ||= name(v.sessionId) ?? ''
      this.cwd ||= name(v.cwd) ?? ''
    }
    if (this.agent === 'dsh' && v.type === 'request/header') { this.model = name(object(object(object(v.data).header).config).model); return }
    const data = object(v.data)
    const message = object(this.agent === 'dsh' ? data.message : v.message)
    const assistant = this.agent === 'claude' ? v.type === 'assistant' : this.agent === 'pi' ? v.type === 'message' && message.role === 'assistant' : v.type === 'assistant/message'
    if (!assistant) return
    if (this.agent === 'claude' && message.model === '<synthetic>') return
    const at = timestamp(this.agent === 'dsh' ? v.time : v.timestamp ?? message.timestamp)
    const messageId = name(this.agent === 'pi' ? v.id : message.id)
    if (!at || !messageId || !this.nativeId) { this.issues.add(t('部分用量缺少时间或消息标识')); return }
    const usage = this.agent === 'dsh' ? data.usage : message.usage
    const measured = nativeTokens(usage, this.agent)
    const model = name(this.agent === 'dsh' ? object(message.source).model : message.model) ?? this.model
    const hour = object(object(usage).cache_creation).ephemeral_1h_input_tokens
    // Claude message IDs are global. Pi branches may copy entries, preserving ID + timestamp.
    const id = usageHash(this.agent === 'claude' ? [messageId, name(v.requestId)] : this.agent === 'pi' ? [messageId, at] : [this.nativeId, messageId])
    this.add({ id, nativeId: this.nativeId, at, model, tokens: measured, requests: 1, singleRequest: true,
      ...(this.agent === 'claude' ? { cacheWriteHour: measured?.cacheWrite === 0 ? 0 : Number.isSafeInteger(hour) && hour >= 0 ? hour : null } : {}) })
  }
  private add(fact: UsageFact) {
    const prev = this.facts.get(fact.id)
    // A later fragment without usage cannot erase an already measured response.
    if (prev?.tokens && !fact.tokens) return
    this.facts.set(fact.id, fact)
    if (this.facts.size > 500000) throw new Error(t('用量记录超过读取上限'))
  }
  finish(): UsageFile {
    if (!this.nativeId || !isAbsolute(this.cwd) && !this.agent.startsWith('workbuddy') && this.agent !== 'antigravity') throw new Error(t('原生记录缺少可识别的会话或工作目录'))
    return { nativeId: this.nativeId, cwd: this.cwd, parentId: this.parentId, facts: [...this.facts.values()], issues: [...this.issues], ...(this.nativeTotal ? { nativeTotal: this.nativeTotal } : {}) }
  }
}
