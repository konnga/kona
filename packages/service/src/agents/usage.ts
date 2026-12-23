import { t } from '@kona/shared/i18n'
import { readFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AgentId } from '@kona/shared/protocol'
import { isWorkbuddyAgent, type WorkbuddyRuntimeCredential } from '@kona/shared/workbuddy-runtime'
import { usageWindowLabel, type AgentUsage, type AgentUsageWindow } from '@kona/shared/agent-usage'
import { JsonProcess, record } from './json-process'
import { readDeepseekBalance } from './deepseek-balance'
import { readWorkbuddyCredits } from './workbuddy-credits'

const exec = promisify(execFile)
export type UsageResult = Pick<AgentUsage, 'state' | 'detail' | 'windows' | 'balance' | 'credits' | 'failureKind' | 'retryAt' | 'automaticPaused'>
const unavailable = (failureKind: AgentUsage['failureKind'] = 'network'): UsageResult => ({ state: 'unavailable', detail: t('暂时无法读取额度，请检查原客户端后刷新。'), windows: [], ...(failureKind ? { failureKind } : {}) })
const signedOut = (): UsageResult => ({ state: 'signed-out', detail: t('需要在原客户端登录后刷新额度；自动读取已暂停。'), windows: [], failureKind: 'login-required', automaticPaused: true })
const unsupported = (detail = t('此 Agent 暂未提供可读取的额度接口。')): UsageResult => ({ state: 'unsupported', detail, windows: [] })
function percent(value: unknown): value is number { return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100 }
function text(value: unknown, fallback: string) { return typeof value === 'string' && value.trim() ? value.trim().slice(0, 120) : fallback }
function instant(value: unknown, seconds = false): number | null {
  const time = typeof value === 'number' ? value * (seconds ? 1000 : 1) : typeof value === 'string' ? Date.parse(value) : NaN
  return Number.isFinite(time) && time >= Date.UTC(2000, 0, 1) && time <= 8640000000000000 ? time : null
}
export function codexUsageWindows(value: unknown): AgentUsageWindow[] {
  const response = record(value), byId = record(response.rateLimitsByLimitId)
  const limits = Object.keys(byId).length ? Object.entries(byId) : [['codex', response.rateLimits] as const]
  const windows: AgentUsageWindow[] = []
  for (const [key, raw] of limits.slice(0, 16)) {
    const limit = record(raw), group = text(limit.limitName, text(limit.limitId, key))
    for (const name of ['primary', 'secondary']) {
      const window = record(limit[name]), minutes = window.windowDurationMins
      if (!percent(window.usedPercent) || typeof minutes !== 'number' || !Number.isSafeInteger(minutes) || minutes <= 0) continue
      windows.push({ id: `${text(key, 'codex')}:${name}`, group, label: usageWindowLabel(minutes), durationMinutes: minutes, usedPercent: window.usedPercent, resetsAt: instant(window.resetsAt, true) })
    }
  }
  return windows
}
export function antigravityUsageWindows(value: unknown): AgentUsageWindow[] {
  const response = record(value), command = record(response.command), data = record(command.data)
  if (response.status !== 'SUCCESS' || command.name !== 'usage' || (typeof response.num_turns === 'number' && response.num_turns > 0) || !Array.isArray(data.groups)) return []
  const windows: AgentUsageWindow[] = []
  for (const raw of data.groups.slice(0, 16)) {
    const group = record(raw)
    for (const rawBucket of (Array.isArray(group.buckets) ? group.buckets : []).slice(0, 16)) {
      const bucket = record(rawBucket), remaining = bucket.remaining_fraction
      if (bucket.disabled === true || typeof remaining !== 'number' || !percent(remaining * 100)) continue
      const minutes = bucket.window === '5h' ? 300 : bucket.window === 'weekly' ? 10080 : null
      windows.push({ id: text(bucket.id, `${text(group.name, t('额度'))}:${bucket.window}`), group: text(group.name, t('额度')), label: minutes === null ? text(bucket.name, t('额度')) : usageWindowLabel(minutes), durationMinutes: minutes, usedPercent: 100 - remaining * 100, resetsAt: instant(bucket.reset_time) })
    }
  }
  return windows
}
export function claudeUsageWindows(value: unknown): AgentUsageWindow[] {
  const response = record(value), windows: AgentUsageWindow[] = []
  for (const [id, raw] of Object.entries(response).slice(0, 32)) {
    if (id !== 'five_hour' && id !== 'seven_day' && !id.startsWith('seven_day_')) continue
    const window = record(raw)
    if (!percent(window.utilization)) continue
    const minutes = id === 'five_hour' ? 300 : 10080
    const group = id === 'five_hour' || id === 'seven_day' ? 'Claude' : text(id.slice('seven_day_'.length).replaceAll('_', ' '), 'Claude')
    windows.push({ id, group, label: usageWindowLabel(minutes), durationMinutes: minutes, usedPercent: window.utilization, resetsAt: instant(window.resets_at) })
  }
  return windows
}
function ready(windows: AgentUsageWindow[]): UsageResult { return windows.length ? { state: 'ready', detail: t('原生账号额度'), windows } : unavailable() }
export function usageRetryAt(value: string | null, now = Date.now()): number | undefined {
  if (!value?.trim()) return
  const seconds = /^\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : NaN
  const instant = Number.isFinite(seconds) ? now + seconds * 1000 : Date.parse(value)
  return Number.isFinite(instant) && instant > now && instant <= 8640000000000000 ? instant : undefined
}
function diagnosticRetryAt(text: string) { return usageRetryAt(text.match(/retry[-_ ]after["']?\s*[=:]\s*["']?(\d+)/i)?.[1] ?? null) }
export function antigravityUsageVersion(value: string) {
  const version = value.match(/(?:^|\s|v)(\d+)\.(\d+)\.(\d+)(?:\b|$)/)
  if (!version) return false
  const [major, minor, patch] = version.slice(1).map(Number)
  return major! > 1 || major === 1 && (minor! > 1 || minor === 1 && patch! >= 11)
}
export function antigravityUsageFailure(output: string, error: string, timedOut = false): UsageResult {
  const text = `${output}\n${error}`
  if (/Authentication required\. Please visit the URL|not (?:logged|signed) in|not authenticated|unauthenticated|please (?:sign|log) in|no credentials|authentication required/i.test(text)) return signedOut()
  if (/\b429\b|rate.?limit|too many requests|RESOURCE_EXHAUSTED/i.test(text)) {
    return { state: 'unavailable', detail: t('额度接口暂时限流，稍后会重试。'), failureKind: 'rate-limited', retryAt: diagnosticRetryAt(text) ?? Date.now() + 15 * 60 * 1000, windows: [] }
  }
  return unavailable(timedOut ? 'timeout' : 'parse')
}
async function codexUsage(command: string, cwd: string, env: NodeJS.ProcessEnv, signal: AbortSignal): Promise<UsageResult> {
  const process = new JsonProcess(command, ['app-server'], cwd, env)
  const cancel = () => process.kill()
  process.on('fault', cancel)
  process.on('frame', frame => { if (frame.method && frame.id !== undefined && process.alive) process.send({ jsonrpc: '2.0', id: frame.id, error: { code: -32601, message: 'Quota reader does not execute requests' } }) })
  signal.addEventListener('abort', cancel, { once: true })
  try {
    if (signal.aborted) return unavailable()
    await process.request('initialize', { clientInfo: { name: 'kona-usage', title: 'Kona', version: '0.1.0' } }, 'rpc', 10000)
    process.send({ jsonrpc: '2.0', method: 'initialized', params: {} })
    const account = await process.request('account/read', { refreshToken: false }, 'rpc', 10000)
    if (record(account.account).type !== 'chatgpt') return account.requiresOpenaiAuth === false || record(account.account).type === 'apiKey' ? unsupported(t('当前使用 API 配置，没有 ChatGPT 的 5h / 1w 订阅额度。')) : signedOut()
    return ready(codexUsageWindows(await process.request('account/rateLimits/read', {}, 'rpc', 10000)))
  } catch (error) {
    const text = error instanceof Error ? error.message : ''
    if (/429|rate.?limit|too many requests/i.test(text)) return { ...unavailable('rate-limited'), retryAt: diagnosticRetryAt(text) ?? Date.now() + 15 * 60 * 1000 }
    return unavailable(signal.aborted ? 'cancelled' : /超时|timeout/i.test(text) ? 'timeout' : 'network')
  }
  finally { signal.removeEventListener('abort', cancel); process.kill(); await process.closed; process.stderr = '' }
}
async function captureUsageCommand(command: string, args: string[], env: NodeJS.ProcessEnv, signal: AbortSignal, timeout: number) {
  const process = new JsonProcess(command, args, tmpdir(), { ...env, AGY_CLI_DISABLE_AUTO_UPDATE: 'true' })
  let stdout = '', timedOut = false, exceeded = false, code: number | null = null
  const cancel = () => process.kill(), timer = setTimeout(() => { timedOut = true; cancel() }, timeout)
  process.on('fault', cancel)
  process.on('exit', value => { code = value })
  process.child.stdout.on('data', (chunk: string) => { if (stdout.length + chunk.length > 512 * 1024) { exceeded = true; cancel() } else stdout += chunk })
  process.child.stderr.on('data', () => { if (process.stderr.includes('Authentication required. Please visit the URL')) cancel() })
  signal.addEventListener('abort', cancel, { once: true })
  try {
    if (signal.aborted) cancel()
    await process.closed
    return { stdout, stderr: process.stderr, timedOut, exceeded, code }
  } finally { clearTimeout(timer); signal.removeEventListener('abort', cancel); process.kill(); await process.closed; process.stderr = ''; stdout = '' }
}
async function antigravityUsage(command: string, env: NodeJS.ProcessEnv, signal: AbortSignal): Promise<UsageResult> {
  try {
    const version = await captureUsageCommand(command, ['--version'], env, signal, 5000)
    if (signal.aborted) return unavailable('cancelled')
    if (version.timedOut) return unavailable('timeout')
    if (version.code !== 0 || !antigravityUsageVersion(version.stdout || version.stderr)) return { ...unsupported(t('需要 agy 1.1.11 或更新版本才能安全读取额度，请更新后重试。')), failureKind: 'version' }
    const result = await captureUsageCommand(command, ['-p', '/usage', '--output-format', 'json', '--print-timeout', '20s'], env, signal, 30000)
    if (signal.aborted) return unavailable('cancelled')
    if (result.exceeded) return unavailable('parse')
    let value: Record<string, unknown> = {}
    try { value = record(JSON.parse(result.stdout.slice(result.stdout.indexOf('{')))) } catch {}
    if (typeof value.num_turns === 'number' && value.num_turns > 0) return { ...unsupported(t('此版本没有将 /usage 识别为额度命令，已停止额度读取。')), failureKind: 'command-unsupported', automaticPaused: true }
    const windows = antigravityUsageWindows(value)
    return windows.length ? ready(windows) : antigravityUsageFailure(result.stdout, result.stderr, result.timedOut)
  } catch { return unavailable(signal.aborted ? 'cancelled' : 'network') }
}
async function claudeUsage(env: NodeJS.ProcessEnv, signal: AbortSignal): Promise<UsageResult> {
  const merged = { ...process.env, ...env }, directory = merged.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
  let token = '', credential = ''
  try {
    let settings: Record<string, unknown> = {}
    try { settings = record(record(JSON.parse(await readFile(join(directory, 'settings.json'), 'utf8'))).env) } catch {}
    const configured = { ...merged, ...settings }
    if (configured.ANTHROPIC_API_KEY || configured.ANTHROPIC_AUTH_TOKEN || configured.ANTHROPIC_BASE_URL) return unsupported(t('当前使用 API 配置，没有 Claude 的 5h / 1w 订阅额度。'))
    token = typeof configured.CLAUDE_CODE_OAUTH_TOKEN === 'string' ? configured.CLAUDE_CODE_OAUTH_TOKEN : ''
    if (!token) {
      try { credential = await readFile(join(directory, '.credentials.json'), 'utf8') } catch {}
      if (!credential && process.platform === 'darwin' && !merged.CLAUDE_CONFIG_DIR) {
        try { credential = (await exec('/usr/bin/security', ['find-generic-password', '-s', 'Claude Code-credentials', '-w'], { timeout: 5000, maxBuffer: 65536, signal })).stdout } catch {}
      }
      const oauth = record(record(JSON.parse(credential || '{}')).claudeAiOauth)
      if (typeof oauth.accessToken === 'string') token = oauth.accessToken
    }
    if (!token || /[\r\n]/.test(token)) return signedOut()
    const response = await fetch('https://api.anthropic.com/api/oauth/usage', { headers: { authorization: `Bearer ${token}`, 'anthropic-beta': 'oauth-2025-04-20' }, signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]), redirect: 'error' })
    if (response.status === 401 || response.status === 403) return signedOut()
    if (!response.ok) {
      const retryAt = usageRetryAt(response.headers.get('retry-after'))
      return { ...unavailable(response.status === 429 ? 'rate-limited' : 'network'), ...(retryAt !== undefined ? { retryAt } : response.status === 429 ? { retryAt: Date.now() + 15 * 60 * 1000 } : {}) }
    }
    const body = await response.text()
    return body.length <= 256 * 1024 ? ready(claudeUsageWindows(JSON.parse(body))) : unavailable()
  } catch { return unavailable() }
  finally { token = ''; credential = '' }
}
export async function readAgentUsage(id: AgentId, command: string | null, cwd: string, env: NodeJS.ProcessEnv, signal: AbortSignal, workbuddyCredential?: WorkbuddyRuntimeCredential): Promise<UsageResult> {
  if (!command) return { state: 'not-installed', detail: t('本机尚未安装此 Agent。'), windows: [] }
  if (signal.aborted) return unavailable()
  if (id === 'codex') return codexUsage(command, cwd, env, signal)
  if (id === 'antigravity') return antigravityUsage(command, env, signal)
  if (id === 'claude') return claudeUsage(env, signal)
  if (id === 'dsh') return readDeepseekBalance(env, signal)
  if (isWorkbuddyAgent(id)) return readWorkbuddyCredits(id, workbuddyCredential, signal)
  return unsupported()
}
