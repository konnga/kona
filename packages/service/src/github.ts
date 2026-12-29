import { gitExecutable } from './git/executable'
import { t } from '@kona/shared/i18n'
import { spawn } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { findExecutable } from './agents/catalog'
import type { GitHubAuthSource, PullRequest } from '@kona/shared/pull-requests'

const repositoryPattern = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/
export function repositoryName(value: string): string {
  if (!repositoryPattern.test(value) || ['.', '..'].includes(value.split('/')[1]!)) throw new Error(t('GitHub 仓库名称无效。'))
  return value
}
export function githubRepository(address: string): string | null {
  let path: string
  const ssh = /^git@github\.com:([^?#\s]+)$/i.exec(address)
  if (ssh) path = ssh[1]!
  else {
    try {
      const url = new URL(address)
      if (url.hostname.toLowerCase() !== 'github.com' || url.port || url.password || url.search || url.hash || !['https:', 'ssh:'].includes(url.protocol) || url.protocol === 'ssh:' && url.username !== 'git' || url.protocol === 'https:' && url.username) return null
      path = url.pathname.replace(/^\//, '')
    } catch { return null }
  }
  try { return repositoryName(path.replace(/\/$/, '').replace(/\.git$/, '')) } catch { return null }
}
export function pullRequestURL(value: string): { repo: string; number: number; url: string } {
  let url: URL
  try { url = new URL(value) } catch { throw new Error(t('请填写完整的 GitHub PR 地址。')) }
  const match = /^\/([^/]+\/[^/]+)\/pull\/([1-9][0-9]*)\/?$/.exec(url.pathname)
  if (url.protocol !== 'https:' || url.hostname !== 'github.com' || url.port || url.username || url.password || url.search || url.hash || !match) throw new Error(t('首版只支持 github.com 的普通 PR 地址。'))
  const repo = repositoryName(match[1]!), number = Number(match[2]); if (!Number.isSafeInteger(number)) throw new Error(t('PR 编号无效。'))
  return { repo, number, url: `https://github.com/${repo}/pull/${number}` }
}
export function branchName(value: string): string {
  if (!value || value.length > 240 || /[\x00-\x20\x7f~^:?*\[\\]/.test(value) || value.startsWith('-') || value.includes('..') || value.includes('@{') || value.split('/').some(part => !part || part.startsWith('.') || part.endsWith('.') || part.endsWith('.lock'))) throw new Error(t('分支名称无效。'))
  return value
}
function number(value: unknown) { if (!Number.isSafeInteger(value) || Number(value) <= 0) throw new Error(t('GitHub 返回了无效的标识。')); return Number(value) }
function text(value: unknown, max = 1000) { if (typeof value !== 'string' || value.length > max || value.includes('\0')) throw new Error(t('GitHub 返回的文本不兼容。')); return value }
function oid(value: unknown) { const result = text(value, 64); if (!/^[a-f0-9]{40}$/.test(result)) throw new Error(t('GitHub 提交标识不兼容。')); return result }
export interface GitCredential {
  username: string
  password: string
}

const GENERIC_GIT_USERNAMES = new Set([
  'x-access-token',
  'oauth2',
  'git',
  'token',
  'github',
  'github-actions',
  'personal-access-token',
  'pat',
])

export function cleanGitCredentialAccount(username: string): string | null {
  const trimmed = username.trim()
  if (!trimmed || trimmed.length > 100 || trimmed.includes('@') || /[\s\x00-\x1f]/.test(trimmed)) return null
  if (GENERIC_GIT_USERNAMES.has(trimmed.toLowerCase())) return null
  return trimmed
}

export function readGitCredential(cwd: string): Promise<GitCredential | null> {
  return new Promise(resolveCredential => {
    const child = spawn(
      gitExecutable(),
      ['--no-replace-objects', '-c', 'core.fsmonitor=false', '-c', 'credential.interactive=false', 'credential', 'fill'],
      {
        cwd,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
      },
    )
    let out = ''
    let settled = false
    const finish = (value: GitCredential | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolveCredential(value)
    }
    const timer = setTimeout(() => {
      try { child.kill() } catch {}
      finish(null)
    }, 4000)
    child.stdout?.on('data', chunk => {
      if (out.length < 16384) out += String(chunk)
    })
    child.on('error', () => finish(null))
    child.on('close', code => {
      if (code !== 0) { finish(null); return }
      let username = ''
      let password = ''
      for (const line of out.split(/\r?\n/)) {
        if (line.startsWith('username=')) username = line.slice('username='.length).trim()
        else if (line.startsWith('password=')) password = line.slice('password='.length).trim()
      }
      finish(password ? { username, password } : null)
    })
    child.stdin?.on('error', () => {})
    child.stdin?.end('protocol=https\nhost=github.com\n\n')
  })
}

export async function readGhHostsAccount(): Promise<{ configured: boolean; user: string | null }> {
  const candidates: string[] = []
  if (process.env.GH_CONFIG_DIR?.trim()) {
    candidates.push(join(process.env.GH_CONFIG_DIR.trim(), 'hosts.yml'))
  } else {
    candidates.push(join(homedir(), '.config', 'gh', 'hosts.yml'))
    if (process.platform === 'win32' && process.env.APPDATA) {
      candidates.push(join(process.env.APPDATA, 'GitHub CLI', 'hosts.yml'))
    }
  }
  for (const file of candidates) {
    try {
      const info = await stat(file)
      if (!info.isFile() || info.size > 65536) continue
      const content = await readFile(file, 'utf8')
      const lines = content.split(/\r?\n/)
      let inGitHub = false
      for (const line of lines) {
        if (!line.trim() || line.trim().startsWith('#')) continue
        if (!/^\s/.test(line)) {
          const host = line.split(':')[0]?.trim().replace(/^['"]|['"]$/g, '').toLowerCase()
          inGitHub = host === 'github.com'
          continue
        }
        if (inGitHub) {
          const match = /^\s+user:\s*(.+?)\s*$/.exec(line)
          if (match) {
            const login = match[1]!.replace(/^['"]|['"]$/g, '').trim()
            if (/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(login)) return { configured: true, user: login }
            return { configured: true, user: null }
          }
        }
      }
      if (inGitHub) return { configured: true, user: null }
    } catch {}
  }
  return { configured: false, user: null }
}

type GitHubTransport =
  | { kind: 'cli'; command: string; cwd: string }
  | { kind: 'token'; token: string; source: Exclude<GitHubAuthSource, 'gh' | 'none'>; fetchImpl: typeof fetch }

export interface GitHubRepository { id: number; name: string; network: number; defaultBranch: string; archived: boolean; push: boolean }
export class GitHub {
  private constructor(
    private readonly transport: GitHubTransport,
    readonly fingerprint: string,
    readonly source: Exclude<GitHubAuthSource, 'none'>,
  ) {}
  get command(): string {
    return this.transport.kind === 'cli' ? this.transport.command : ''
  }
  static async open(command: string, cwd: string) {
    if (!command || command.length > 4096 || /[\x00-\x1f]/.test(command)) throw new Error(t('GitHub CLI 路径无效。'))
    const executable = await findExecutable(command)
    if (!executable) throw new Error(t('未找到 GitHub CLI。请安装 gh，在本机执行 gh auth login，再填写可执行文件路径。'))
    const meta = await stat(executable); if (!meta.isFile()) throw new Error(t('GitHub CLI 必须是可执行文件。'))
    return new GitHub(
      { kind: 'cli', command: executable, cwd },
      createHash('sha256').update(JSON.stringify([executable, meta.dev, meta.ino, meta.size, meta.mtimeMs])).digest('hex'),
      'gh',
    )
  }
  static fromToken(token: string, source: Exclude<GitHubAuthSource, 'gh' | 'none'>, fetchImpl: typeof fetch = fetch) {
    const trimmed = token.trim()
    if (!trimmed || trimmed.length > 500 || /[\x00-\x1f\r\n]/.test(trimmed)) {
      throw new Error(t('GitHub 凭据格式无效。'))
    }
    return new GitHub(
      { kind: 'token', token: trimmed, source, fetchImpl },
      createHash('sha256').update(JSON.stringify(['token', source, trimmed])).digest('hex'),
      source,
    )
  }
  private async runCli(command: string, cwd: string, args: string[], input: unknown, signal?: AbortSignal): Promise<unknown> {
    if (signal?.aborted) throw new Error(t('PR 检查已取消。'))
    const env = { ...process.env }
    for (const key of Object.keys(env)) if (key.startsWith('GIT_') || ['GH_HOST', 'GH_REPO', 'GH_DEBUG', 'DEBUG', 'GH_FORCE_TTY', 'GH_BROWSER', 'GH_PAGER', 'PAGER'].includes(key)) delete env[key]
    env.GH_PROMPT_DISABLED = '1'; env.GH_NO_UPDATE_NOTIFIER = '1'; env.GH_NO_EXTENSION_UPDATE_NOTIFIER = '1'; env.NO_COLOR = '1'
    return new Promise((resolve, reject) => {
      const child = spawn(command, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32', windowsHide: true })
      const chunks: Buffer[] = []; let size = 0, failed = false, killTimer: ReturnType<typeof setTimeout> | undefined
      const kill = (signal: NodeJS.Signals) => { try { if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, signal); else child.kill(signal) } catch {} }
      const stop = () => { failed = true; kill('SIGTERM'); killTimer = setTimeout(() => kill('SIGKILL'), 500) }
      const timer = setTimeout(stop, 30000); signal?.addEventListener('abort', stop, { once: true })
      child.stdout.on('data', (bytes: Buffer) => { size += bytes.length; if (size > 4 * 1024 * 1024) stop(); else chunks.push(bytes) }); child.stderr.resume()
      child.stdin.on('error', () => {}); child.stdin.end(input === undefined ? undefined : JSON.stringify(input))
      child.on('error', () => { failed = true })
      child.on('close', code => {
        clearTimeout(timer); if (killTimer) clearTimeout(killTimer); signal?.removeEventListener('abort', stop); if (failed) kill('SIGKILL')
        if (signal?.aborted) { reject(new Error(t('PR 检查已取消。'))); return }
        if (failed || code !== 0) { reject(new Error(t('GitHub 请求未完成。请核对 gh 登录、网络及仓库权限；创建结果可能需要重新核对。'))); return }
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))) } catch { reject(new Error(t('GitHub 返回了无法核对的结果。'))) }
      })
    })
  }
  private async runToken(token: string, fetchImpl: typeof fetch, path: string, input: unknown, signal?: AbortSignal): Promise<unknown> {
    if (signal?.aborted) throw new Error(t('PR 检查已取消。'))
    const pathOnly = path.split('?')[0]!
    if (pathOnly.split('/').includes('..') || pathOnly.includes('\\')) throw new Error(t('GitHub 请求路径无效。'))
    const controller = new AbortController()
    const onAbort = () => controller.abort()
    signal?.addEventListener('abort', onAbort, { once: true })
    const timer = setTimeout(() => controller.abort(), 30000)
    try {
      const response = await fetchImpl(`https://api.github.com/${path}`, {
        method: input === undefined ? 'GET' : 'POST',
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'Kona-Desktop',
          Authorization: `Bearer ${token}`,
          ...(input === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(input === undefined ? {} : { body: JSON.stringify(input) }),
        redirect: 'manual',
        signal: controller.signal,
      })
      if (signal?.aborted) throw new Error(t('PR 检查已取消。'))
      if (!response.ok) {
        if (response.status === 401) throw new Error(t('GitHub 登录已失效或凭据无效，请重新登录本机 Git 或更新 GitHub Token。'))
        if (response.status === 403) throw new Error(t('GitHub 请求被拒绝。请核对账号权限、Token 范围或网络状态。'))
        throw new Error(t('GitHub 请求未完成。请核对 GitHub 登录、网络及仓库权限；创建结果可能需要重新核对。'))
      }
      const declared = Number(response.headers.get('content-length') || 0)
      if (declared > 4 * 1024 * 1024) throw new Error(t('GitHub 返回了无法核对的结果。'))
      const body = await response.text()
      if (Buffer.byteLength(body, 'utf8') > 4 * 1024 * 1024) throw new Error(t('GitHub 返回了无法核对的结果。'))
      try {
        return JSON.parse(body)
      } catch {
        throw new Error(t('GitHub 返回了无法核对的结果。'))
      }
    } catch (error) {
      if (signal?.aborted) throw new Error(t('PR 检查已取消。'))
      if (error instanceof Error && (
        error.message === t('PR 检查已取消。')
        || error.message === t('GitHub 请求路径无效。')
        || error.message === t('GitHub 登录已失效或凭据无效，请重新登录本机 Git 或更新 GitHub Token。')
        || error.message === t('GitHub 请求被拒绝。请核对账号权限、Token 范围或网络状态。')
        || error.message === t('GitHub 请求未完成。请核对 GitHub 登录、网络及仓库权限；创建结果可能需要重新核对。')
        || error.message === t('GitHub 返回了无法核对的结果。')
      )) {
        throw error
      }
      throw new Error(t('GitHub 请求未完成。请核对 GitHub 登录、网络及仓库权限；创建结果可能需要重新核对。'))
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
  }
  async api(path: string, input?: unknown, signal?: AbortSignal): Promise<any> {
    // Endpoints are assembled only from validated repository/ref/number fields.
    if (!/^(user|repos\/)/.test(path) || /[\r\n\0]/.test(path)) throw new Error(t('GitHub 请求路径无效。'))
    if (this.transport.kind === 'token') {
      return this.runToken(this.transport.token, this.transport.fetchImpl, path, input, signal)
    }
    return this.runCli(
      this.transport.command,
      this.transport.cwd,
      ['api', '--hostname', 'github.com', '--method', input === undefined ? 'GET' : 'POST', '-H', 'Accept: application/vnd.github+json', '-H', 'X-GitHub-Api-Version: 2022-11-28', ...(input === undefined ? [] : ['--input', '-']), path],
      input,
      signal,
    )
  }
  async actor(signal?: AbortSignal) { const value = await this.api('user', undefined, signal); return { id: number(value.id), login: text(value.login, 100) } }
  async repository(repo: string, signal?: AbortSignal): Promise<GitHubRepository> {
    const value = await this.api(`repos/${repositoryName(repo)}`, undefined, signal), name = repositoryName(text(value.full_name))
    if (name.toLowerCase() !== repo.toLowerCase()) throw new Error(t('仓库已改名或跳转，请先更新 Git 远程配置。'))
    return { id: number(value.id), name, network: number(value.source?.id ?? value.id), defaultBranch: branchName(text(value.default_branch, 240)), archived: value.archived === true || value.disabled === true, push: value.permissions?.push === true }
  }
  async branch(repo: string, branch: string, signal?: AbortSignal): Promise<string> {
    const value = await this.api(`repos/${repositoryName(repo)}/branches/${encodeURIComponent(branchName(branch))}`, undefined, signal)
    if (value.name !== branch) throw new Error(t('远端分支已改名，请重新选择。'))
    return oid(value.commit?.sha)
  }
  async pull(repo: string, id: number, signal?: AbortSignal): Promise<PullRequest> { return this.parsePull(repo, await this.api(`repos/${repositoryName(repo)}/pulls/${number(id)}`, undefined, signal)) }
  parsePull(repo: string, value: any): PullRequest {
    const numberValue = number(value.number), url = pullRequestURL(text(value.html_url, 2048)), baseRepo = repositoryName(text(value.base?.repo?.full_name)), headRepo = value.head?.repo ? repositoryName(text(value.head.repo.full_name)) : ''
    if (url.repo.toLowerCase() !== repo.toLowerCase() || baseRepo.toLowerCase() !== repo.toLowerCase() || url.number !== numberValue || !['open', 'closed'].includes(value.state)) throw new Error(t('GitHub 返回的 PR 与目标仓库不一致。'))
    return { repo: baseRepo, number: numberValue, url: `https://github.com/${baseRepo}/pull/${numberValue}`, title: text(value.title, 1000), state: value.merged || value.merged_at ? 'merged' : value.state, draft: value.draft === true, baseRepo, headRepo, baseBranch: branchName(text(value.base.ref, 240)), headBranch: branchName(text(value.head.ref, 240)), baseOid: oid(value.base.sha), headOid: oid(value.head.sha), checkedAt: Date.now() }
  }
  async existing(base: string, head: string, headBranch: string, baseBranch: string, signal?: AbortSignal): Promise<PullRequest[]> {
    const query = new URLSearchParams({ state: 'open', head: `${head.split('/')[0]}:${headBranch}`, base: baseBranch, per_page: '100' })
    const values = await this.api(`repos/${repositoryName(base)}/pulls?${query}`, undefined, signal)
    if (!Array.isArray(values) || values.length >= 100) throw new Error(t('匹配 PR 过多或列表无法核对，请在 GitHub 中检查。'))
    return values.map(value => this.parsePull(base, value)).filter(value => value.headRepo.toLowerCase() === head.toLowerCase() && value.headBranch === headBranch && value.baseBranch === baseBranch)
  }
}
