import { t } from '../shared/i18n'
import { spawn } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { findExecutable } from './agents/catalog'
import type { PullRequest } from '../shared/pull-requests'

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
export interface GitHubRepository { id: number; name: string; network: number; defaultBranch: string; archived: boolean; push: boolean }
export class GitHub {
  private constructor(readonly command: string, readonly fingerprint: string, private cwd: string) {}
  static async open(command: string, cwd: string) {
    if (!command || command.length > 4096 || /[\x00-\x1f]/.test(command)) throw new Error(t('GitHub CLI 路径无效。'))
    const executable = await findExecutable(command)
    if (!executable) throw new Error(t('未找到 GitHub CLI。请安装 gh，在本机执行 gh auth login，再填写可执行文件路径。'))
    const meta = await stat(executable); if (!meta.isFile()) throw new Error(t('GitHub CLI 必须是可执行文件。'))
    return new GitHub(executable, createHash('sha256').update(JSON.stringify([executable, meta.dev, meta.ino, meta.size, meta.mtimeMs])).digest('hex'), cwd)
  }
  private async run(args: string[], input: unknown, signal?: AbortSignal): Promise<unknown> {
    if (signal?.aborted) throw new Error(t('PR 检查已取消。'))
    const env = { ...process.env }
    for (const key of Object.keys(env)) if (key.startsWith('GIT_') || ['GH_HOST', 'GH_REPO', 'GH_DEBUG', 'DEBUG', 'GH_FORCE_TTY', 'GH_BROWSER', 'GH_PAGER', 'PAGER'].includes(key)) delete env[key]
    env.GH_PROMPT_DISABLED = '1'; env.GH_NO_UPDATE_NOTIFIER = '1'; env.GH_NO_EXTENSION_UPDATE_NOTIFIER = '1'; env.NO_COLOR = '1'
    return new Promise((resolve, reject) => {
      const child = spawn(this.command, args, { cwd: this.cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32', windowsHide: true })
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
  async api(path: string, input?: unknown, signal?: AbortSignal): Promise<any> {
    // Endpoints are assembled only from validated repository/ref/number fields.
    if (!/^(user|repos\/)/.test(path) || /[\r\n\0]/.test(path)) throw new Error(t('GitHub 请求路径无效。'))
    return this.run(['api', '--hostname', 'github.com', '--method', input === undefined ? 'GET' : 'POST', '-H', 'Accept: application/vnd.github+json', '-H', 'X-GitHub-Api-Version: 2022-11-28', ...(input === undefined ? [] : ['--input', '-']), path], input, signal)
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
