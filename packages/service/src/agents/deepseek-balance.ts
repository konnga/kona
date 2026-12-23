import { t } from '@kona/shared/i18n'
import { open, lstat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { parse as parseYaml } from 'yaml'
import type { AgentBalance } from '@kona/shared/agent-usage'
import type { UsageResult } from './usage'
import { record } from './json-process'

interface Credentials { token: string; kind: 'harness-account' | 'api-key' }
const safeToken = (value: unknown): value is string => typeof value === 'string' && value.length > 12 && value.length <= 16384 && /^[\x21-\x7e]+$/.test(value)
const expand = (value: string) => value.startsWith('~/') ? join(homedir(), value.slice(2)) : resolve(value)
const failed = (failureKind: NonNullable<UsageResult['failureKind']>, detail: string): UsageResult => ({ state: 'unavailable', windows: [], failureKind, detail })
const signedOut = (): UsageResult => ({ state: 'signed-out', detail: t('请在 DeepSeek Harness 登录账号或配置官方 API Key 后刷新余额。'), windows: [], failureKind: 'login-required', automaticPaused: true })
export function officialDeepSeekEndpoint(value: string | undefined) {
  if (!value?.trim()) return true
  try { const url = new URL(value); return url.origin === 'https://api.deepseek.com' && !url.username && !url.password && !url.search && !url.hash && ['', '/', '/v1', '/v1/', '/anthropic', '/anthropic/'].includes(url.pathname) } catch { return false }
}
export function parseHarnessCredentials(text: string): Credentials | null {
  try {
    const root = record(parseYaml(text, { maxAliasCount: 0 })); if (root.version !== 1) return null
    const grant = record(record(root.records)['deepseek-account-platform/default']), payload = record(grant.payload)
    if (grant.kind === 'grant' && payload.version === 1 && payload.issuer === 'https://platform.deepseek.com' && safeToken(payload.token)) return { kind: 'harness-account', token: payload.token }
    const key = record(root.refs).DEEPSEEK_API_KEY
    return safeToken(key) ? { kind: 'api-key', token: key } : null
  } catch { return null }
}
async function smallFile(path: string) {
  const meta = await lstat(path); if (!meta.isFile() || meta.size > 128 * 1024) return ''
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try { const info = await file.stat(); if (!info.isFile() || info.size > 128 * 1024) return ''; const bytes = Buffer.alloc(128 * 1024 + 1); const { bytesRead } = await file.read(bytes, 0, bytes.length, 0); return bytesRead <= 128 * 1024 ? bytes.subarray(0, bytesRead).toString('utf8') : '' } finally { await file.close() }
}
function jsonCredentials(input: unknown): Credentials | null {
  const r = record(input)
  for (const key of [r.api_key, r.apiKey, r.token, r.access_token, r.accessToken, r.key, record(r.auth).token]) if (safeToken(key)) return { kind: 'api-key', token: key }
  return null
}
async function credentials(env: NodeJS.ProcessEnv): Promise<Credentials | null> {
  if (safeToken(env.DEEPSEEK_API_KEY)) return { kind: 'api-key', token: env.DEEPSEEK_API_KEY }
  const home = env.DSH_HOME ? expand(env.DSH_HOME) : join(homedir(), '.dsh')
  try { const result = parseHarnessCredentials(await smallFile(join(home, '.credentials.yaml'))); if (result) return result } catch {}
  // Explicit account homes must never fall back to the user's unrelated default login.
  if (env.KONA_USAGE_PROFILE === '1' || env.DSH_HOME) return null
  const deepseek = env.DEEPSEEK_HOME ? expand(env.DEEPSEEK_HOME) : join(homedir(), '.deepseek')
  for (const name of ['credentials.json', 'auth.json']) try { const result = jsonCredentials(JSON.parse(await smallFile(join(deepseek, name)))); if (result) return result } catch {}
  const opencode = env.OPENCODE_HOME ? expand(env.OPENCODE_HOME) : process.platform === 'darwin' ? join(homedir(), 'Library/Application Support/opencode') : process.platform === 'win32' ? join(env.APPDATA || join(homedir(), 'AppData/Roaming'), 'opencode') : join(env.XDG_DATA_HOME || join(homedir(), '.local/share'), 'opencode')
  try { const value = record(JSON.parse(await smallFile(join(opencode, 'auth.json')))); return jsonCredentials(value.deepseek ?? value['deepseek-code']) } catch { return null }
}
function amount(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value))) return null
  const n = Number(value); return Number.isFinite(n) && n >= 0 && n <= 1e12 ? n : null
}
export function deepseekApiBalance(value: unknown): AgentBalance['amounts'] {
  const infos = record(value).balance_infos
  if (!Array.isArray(infos) || infos.length > 10) return []
  const found = new Set<string>(), amounts: AgentBalance['amounts'] = []
  for (const info of infos) {
    const row = record(info); if (!['CNY', 'USD'].includes(row.currency) || found.has(row.currency)) continue
    const total = amount(row.total_balance), granted = amount(row.granted_balance), toppedUp = amount(row.topped_up_balance)
    if (total === null || granted === null || toppedUp === null || Math.abs(total - granted - toppedUp) > .01) return []
    found.add(row.currency); amounts.push({ currency: row.currency, total, granted, toppedUp })
  }
  return amounts
}
export function deepseekHarnessBalance(value: unknown): AgentBalance['amounts'] {
  const data = record(value)
  const sum = (input: unknown) => {
    if (!Array.isArray(input) || input.length > 100) return null
    let total = 0
    for (const raw of input) { const wallet = record(raw); if (wallet.currency !== 'CNY') continue; const balance = amount(wallet.balance); if (balance === null) return null; total += balance }
    return Math.round(total * 1e8) / 1e8
  }
  const toppedUp = sum(data.normal_wallets), granted = sum(data.bonus_wallets)
  return toppedUp === null || granted === null ? [] : [{ currency: 'CNY', total: toppedUp + granted, granted, toppedUp }]
}
export async function readDeepseekBalance(environment: NodeJS.ProcessEnv, signal: AbortSignal, fetcher = fetch): Promise<UsageResult> {
  const isolated = environment.KONA_USAGE_PROFILE === '1', env = isolated ? environment : { ...process.env, ...environment }
  if (!officialDeepSeekEndpoint(env.DEEPSEEK_BASE_URL)) return { state: 'unsupported', windows: [], detail: t('当前使用自定义服务，不能读取 DeepSeek 官方余额。') }
  let auth: Credentials | null = null
  try {
    auth = await credentials(env); if (!auth) return signedOut()
    const account = auth.kind === 'harness-account'
    const response = await fetcher(account ? 'https://platform.deepseek.com/api/v0/users/get_user_summary' : 'https://api.deepseek.com/user/balance', {
      headers: account ? { Accept: 'application/json', 'x-dsh-auth-token': auth.token } : { Accept: 'application/json', Authorization: `Bearer ${auth.token}` },
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]), redirect: 'error',
    })
    if (response.status === 401 || response.status === 403) return signedOut()
    if (response.status === 429) {
      const header = response.headers.get('retry-after'), seconds = header ? Number(header) : NaN, date = header ? Date.parse(header) : NaN
      const retryAt = Number.isFinite(seconds) && seconds > 0 ? Date.now() + Math.min(seconds, 86400) * 1000 : Number.isFinite(date) && date > Date.now() ? Math.min(date, Date.now() + 86400000) : Date.now() + 900000
      return { ...failed('rate-limited', t('DeepSeek 余额读取暂时限流，请稍后刷新。')), retryAt }
    }
    if (!response.ok || Number(response.headers.get('content-length')) > 128 * 1024) return failed('network', t('DeepSeek 余额服务暂时不可用。'))
    const reader = response.body?.getReader(); if (!reader) return failed('parse', t('DeepSeek 未返回余额。'))
    let size = 0; const chunks: Uint8Array[] = []
    try { for (;;) { const part = await reader.read(); if (part.done) break; size += part.value.length; if (size > 128 * 1024) return failed('parse', t('余额响应格式不兼容。')); chunks.push(part.value) } } finally { await reader.cancel().catch(() => {}) }
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8')), data = record(record(value).data)
    if (account && (value.code === 40003 || data.biz_code === 40003)) return signedOut()
    if (account && (value.code !== 0 || data.biz_code !== 0)) return failed('parse', t('DeepSeek 账号暂未返回可用余额。'))
    const amounts = account ? deepseekHarnessBalance(data.biz_data) : deepseekApiBalance(value)
    if (!amounts.length) return failed('parse', t('DeepSeek 暂未返回可用余额。'))
    return { state: 'ready', windows: [], detail: account ? t('DeepSeek Harness 账号余额') : t('DeepSeek API 余额'), balance: { provider: 'deepseek', source: auth.kind, amounts } }
  } catch { return failed(signal.aborted ? 'cancelled' : 'network', signal.aborted ? t('余额读取已取消。') : t('暂时无法读取 DeepSeek 余额，请稍后刷新。')) }
  finally { auth = null }
}
