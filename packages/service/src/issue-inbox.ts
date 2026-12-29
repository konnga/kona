import { gitExecutable } from './git/executable'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import { t } from '@kona/shared/i18n'
import type {
  GitHubInboxKind,
  InboxComment,
  InboxFetchResult,
  InboxIssue,
  InboxItemKind,
  InboxProvider,
  LocalIdea,
  LocalIdeaStatus,
  SaveLocalIdeaInput,
} from '@kona/shared/issue-inbox'
import { findExecutable } from './agents/catalog'
import { githubRepository, readGitCredential } from './github'
import type { PlatformGovernanceService } from './platform-governance'
import type { Store } from './store'

const exec = promisify(execFile)
const GITHUB_TOKEN_SETTING = 'phase3.github.token'
const LINEAR_KEY_SETTING = 'phase3.linear.api-key'
const LOCAL_IDEAS_KEY = 'phase3.local-ideas.v1'

export class IssueInboxService {
  constructor(
    private readonly store: Store,
    private readonly governance: PlatformGovernanceService,
  ) {}

  githubStatus(): { configured: boolean } {
    return { configured: Boolean(this.store.setting(GITHUB_TOKEN_SETTING)?.trim()) }
  }

  saveGitHubToken(token: string): { configured: boolean } {
    const trimmed = token.trim().slice(0, 500)
    this.store.setSetting(GITHUB_TOKEN_SETTING, trimmed)
    return { configured: Boolean(trimmed) }
  }

  linearStatus(): { configured: boolean } {
    return { configured: Boolean(this.store.setting(LINEAR_KEY_SETTING)?.trim()) }
  }

  saveLinearKey(apiKey: string): { configured: boolean } {
    const trimmed = apiKey.trim().slice(0, 500)
    this.store.setSetting(LINEAR_KEY_SETTING, trimmed)
    return { configured: Boolean(trimmed) }
  }

  private readIdeas(): LocalIdea[] {
    try {
      const raw = this.store.setting(LOCAL_IDEAS_KEY)
      if (!raw) return []
      const parsed = JSON.parse(raw)
      if (!Array.isArray(parsed)) return []
      return parsed.filter((item): item is LocalIdea => Boolean(item && typeof item === 'object' && typeof item.id === 'string' && typeof item.title === 'string'))
    } catch {
      return []
    }
  }

  private writeIdeas(ideas: LocalIdea[]): void {
    this.store.setSetting(LOCAL_IDEAS_KEY, JSON.stringify(ideas))
  }

  listIdeas(): LocalIdea[] {
    return this.readIdeas().sort((a, b) => b.updatedAt - a.updatedAt)
  }

  saveIdea(input: SaveLocalIdeaInput): LocalIdea {
    const title = input.title.trim().slice(0, 200)
    if (!title) throw new Error(t('灵感标题不能为空。'))
    const body = (input.body ?? '').trim().slice(0, 20000)
    const projectId = input.projectId ? input.projectId.trim() || null : null
    if (projectId) this.store.project(projectId)
    const tags = [...new Set((input.tags ?? []).map(tag => tag.trim().slice(0, 32)).filter(Boolean))].slice(0, 12)
    const now = Date.now()
    const ideas = this.readIdeas()
    const existingIndex = input.id ? ideas.findIndex(item => item.id === input.id) : -1
    if (existingIndex >= 0) {
      const prev = ideas[existingIndex]!
      const updated: LocalIdea = {
        ...prev,
        title,
        body,
        projectId,
        tags,
        updatedAt: now,
      }
      ideas[existingIndex] = updated
      this.writeIdeas(ideas)
      return updated
    }
    const created: LocalIdea = {
      id: `idea-${randomUUID().slice(0, 12)}`,
      title,
      body,
      projectId,
      tags,
      status: 'open',
      taskId: null,
      createdAt: now,
      updatedAt: now,
    }
    this.writeIdeas([created, ...ideas])
    return created
  }

  setIdeaStatus(id: string, status: LocalIdeaStatus, taskId?: string | null): LocalIdea {
    const ideas = this.readIdeas()
    const index = ideas.findIndex(item => item.id === id)
    if (index < 0) throw new Error(t('未找到该灵感。'))
    const prev = ideas[index]!
    const updated: LocalIdea = {
      ...prev,
      status,
      taskId: taskId !== undefined ? (taskId || null) : prev.taskId,
      updatedAt: Date.now(),
    }
    ideas[index] = updated
    this.writeIdeas(ideas)
    return updated
  }

  deleteIdea(id: string): { ok: boolean } {
    const ideas = this.readIdeas()
    const next = ideas.filter(item => item.id !== id)
    if (next.length === ideas.length) return { ok: false }
    this.writeIdeas(next)
    return { ok: true }
  }

  private async resolveGitHubRepo(cwd: string): Promise<string | null> {
    const gitArgs = ['--no-replace-objects', '-c', 'core.fsmonitor=false']
    try {
      const { stdout } = await exec(gitExecutable(), [...gitArgs, 'remote', 'get-url', 'origin'], { cwd, timeout: 5000, windowsHide: true })
      const repo = githubRepository(stdout.trim())
      if (repo) return repo
    } catch {}
    try {
      const { stdout } = await exec(gitExecutable(), [...gitArgs, 'remote'], { cwd, timeout: 5000, windowsHide: true })
      for (const name of stdout.split(/\r?\n/).map(line => line.trim()).filter(Boolean)) {
        try {
          const res = await exec(gitExecutable(), [...gitArgs, 'remote', 'get-url', name], { cwd, timeout: 5000, windowsHide: true })
          const repo = githubRepository(res.stdout.trim())
          if (repo) return repo
        } catch {}
      }
    } catch {}
    return null
  }

  private async resolveGitHubToken(cwd: string): Promise<string> {
    const saved = this.store.setting(GITHUB_TOKEN_SETTING)?.trim()
    if (saved) return saved
    const envToken = (process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '').trim()
    if (envToken) return envToken
    return (await readGitCredential(cwd))?.password ?? ''
  }

  private githubHeaders(token: string): Record<string, string> {
    return {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Kona-Desktop',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }
  }

  private async fetchGitHubViaApi(project: { id: string; path: string }, kind: GitHubInboxKind): Promise<InboxFetchResult> {
    const isPulls = kind === 'pulls'
    const repo = await this.resolveGitHubRepo(project.path)
    if (!repo) {
      return {
        provider: 'github',
        kind,
        issues: [],
        note: isPulls
          ? t('当前项目未关联 github.com 远端仓库，无法读取 GitHub Pull Requests。')
          : t('当前项目未关联 github.com 远端仓库，无法读取 GitHub Issues。'),
      }
    }
    const token = await this.resolveGitHubToken(project.path)
    const resource = isPulls ? 'pulls' : 'issues'
    const apiUrl = `https://api.github.com/repos/${repo}/${resource}?state=open&per_page=30&sort=updated&direction=desc`
    try {
      let usedToken = Boolean(token)
      let response = await fetch(apiUrl, {
        headers: this.githubHeaders(token),
        signal: AbortSignal.timeout(12000),
      })
      if (response.status === 401 && usedToken) {
        usedToken = false
        response = await fetch(apiUrl, {
          headers: this.githubHeaders(''),
          signal: AbortSignal.timeout(12000),
        })
      }
      if (!response.ok) {
        if (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0') {
          return {
            provider: 'github',
            kind,
            issues: [],
            note: t('GitHub API 已达到匿名限流，请配置 GitHub Token 或安装 gh 后重试。'),
          }
        }
        if (response.status === 401 || response.status === 403 || response.status === 404) {
          return {
            provider: 'github',
            kind,
            issues: [],
            note: usedToken
              ? t('当前 GitHub 凭据无权访问 {0}，请核对仓库权限或更新 GitHub Token。', { 0: repo })
              : isPulls
                ? t('无法读取 {0} 的 Pull Requests（若为私有仓库，请在本机 Git 登录或填写 GitHub Token）。', { 0: repo })
                : t('无法读取 {0} 的 Issues（若为私有仓库，请在本机 Git 登录或填写 GitHub Token）。', { 0: repo }),
          }
        }
        throw new Error(`GitHub API HTTP ${response.status}`)
      }
      if (isPulls) {
        const parsed = await response.json() as {
          number: number
          title: string
          body?: string | null
          html_url: string
          state: string
          updated_at: string
          draft?: boolean
          user?: { login?: string } | null
          labels?: ({ name?: string } | string)[]
          head?: { ref?: string } | null
          base?: { ref?: string } | null
        }[]
        const issues: InboxIssue[] = parsed.map(item => ({
          id: `gh-pr-${project.id}-${item.number}`,
          provider: 'github',
          kind: 'pull_request',
          number: `#${item.number}`,
          title: item.title,
          body: (item.body ?? '').slice(0, 8000),
          url: item.html_url,
          state: item.state.toUpperCase(),
          labels: (item.labels ?? []).map(l => typeof l === 'string' ? l : (l.name ?? '')).filter(Boolean),
          author: item.user?.login ?? '',
          updatedAt: item.updated_at,
          projectId: project.id,
          draft: Boolean(item.draft),
          headRef: item.head?.ref || undefined,
          baseRef: item.base?.ref || undefined,
        }))
        return { provider: 'github', kind, issues, note: issues.length ? '' : t('当前仓库没有未关闭的 GitHub Pull Requests。') }
      }
      const parsed = await response.json() as {
        number: number
        title: string
        body?: string | null
        html_url: string
        state: string
        updated_at: string
        user?: { login?: string } | null
        labels?: ({ name?: string } | string)[]
        pull_request?: unknown
      }[]
      const issues: InboxIssue[] = parsed
        .filter(item => !item.pull_request)
        .map(item => ({
          id: `gh-${project.id}-${item.number}`,
          provider: 'github',
          kind: 'issue',
          number: `#${item.number}`,
          title: item.title,
          body: (item.body ?? '').slice(0, 8000),
          url: item.html_url,
          state: item.state.toUpperCase(),
          labels: (item.labels ?? []).map(l => typeof l === 'string' ? l : (l.name ?? '')).filter(Boolean),
          author: item.user?.login ?? '',
          updatedAt: item.updated_at,
          projectId: project.id,
        }))
      return { provider: 'github', kind, issues, note: issues.length ? '' : t('当前仓库没有未关闭的 GitHub Issues。') }
    } catch (error) {
      return {
        provider: 'github',
        kind,
        issues: [],
        note: isPulls
          ? t('直连 GitHub API 读取 Pull Requests 失败：{0}', { 0: error instanceof Error ? error.message : t('网络或凭据异常') })
          : t('直连 GitHub API 读取 Issues 失败：{0}', { 0: error instanceof Error ? error.message : t('网络或凭据异常') }),
      }
    }
  }

  async list(projectId: string, provider: InboxProvider, kind: GitHubInboxKind = 'issues'): Promise<InboxFetchResult> {
    const project = this.store.project(projectId)
    if (provider === 'github') {
      const ghCmd = this.store.setting('github.command')?.trim() || 'gh'
      const ghExecutable = await findExecutable(ghCmd)
      if (ghExecutable) {
        try {
          if (kind === 'pulls') {
            const { stdout } = await exec(
              ghExecutable,
              ['pr', 'list', '--state', 'open', '--limit', '30', '--json', 'number,title,body,url,labels,state,updatedAt,author,isDraft,headRefName,baseRefName,additions,deletions,changedFiles,reviewDecision'],
              { cwd: project.path, timeout: 15000, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
            )
            const parsed = JSON.parse(stdout) as {
              number: number
              title: string
              body?: string
              url: string
              state: string
              updatedAt: string
              isDraft?: boolean
              headRefName?: string
              baseRefName?: string
              additions?: number
              deletions?: number
              changedFiles?: number
              reviewDecision?: string
              author?: { login?: string }
              labels?: { name?: string }[]
            }[]
            const issues: InboxIssue[] = parsed.map(item => ({
              id: `gh-pr-${project.id}-${item.number}`,
              provider: 'github',
              kind: 'pull_request',
              number: `#${item.number}`,
              title: item.title,
              body: (item.body ?? '').slice(0, 8000),
              url: item.url,
              state: item.state,
              labels: (item.labels ?? []).map(l => l.name ?? '').filter(Boolean),
              author: item.author?.login ?? '',
              updatedAt: item.updatedAt,
              projectId: project.id,
              draft: Boolean(item.isDraft),
              headRef: item.headRefName || undefined,
              baseRef: item.baseRefName || undefined,
              additions: typeof item.additions === 'number' ? item.additions : undefined,
              deletions: typeof item.deletions === 'number' ? item.deletions : undefined,
              changedFiles: typeof item.changedFiles === 'number' ? item.changedFiles : undefined,
              reviewDecision: item.reviewDecision || undefined,
            }))
            return { provider: 'github', kind, issues, note: issues.length ? '' : t('当前仓库没有未关闭的 GitHub Pull Requests。') }
          }
          const { stdout } = await exec(
            ghExecutable,
            ['issue', 'list', '--state', 'open', '--limit', '30', '--json', 'number,title,body,url,labels,state,updatedAt,author'],
            { cwd: project.path, timeout: 15000, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
          )
          const parsed = JSON.parse(stdout) as {
            number: number
            title: string
            body?: string
            url: string
            state: string
            updatedAt: string
            author?: { login?: string }
            labels?: { name?: string }[]
          }[]
          const issues: InboxIssue[] = parsed.map(item => ({
            id: `gh-${project.id}-${item.number}`,
            provider: 'github',
            kind: 'issue',
            number: `#${item.number}`,
            title: item.title,
            body: (item.body ?? '').slice(0, 8000),
            url: item.url,
            state: item.state,
            labels: (item.labels ?? []).map(l => l.name ?? '').filter(Boolean),
            author: item.author?.login ?? '',
            updatedAt: item.updatedAt,
            projectId: project.id,
          }))
          return { provider: 'github', kind, issues, note: issues.length ? '' : t('当前仓库没有未关闭的 GitHub Issues。') }
        } catch {
          // Fall back to direct GitHub REST API using git credential helper / saved token / public access.
        }
      }
      return this.fetchGitHubViaApi(project, kind)
    }

    const apiKey = this.store.setting(LINEAR_KEY_SETTING)?.trim()
    if (!apiKey) {
      return { provider: 'linear', issues: [], note: t('尚未配置 Linear API Key，请在下方输入 Personal API Key 后刷新。') }
    }
    try {
      const response = await fetch('https://api.linear.app/graphql', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: apiKey },
        body: JSON.stringify({
          query: `query {
            issues(first: 30, orderBy: updatedAt, filter: { state: { type: { nin: ["completed", "canceled"] } } }) {
              nodes {
                id identifier title description url updatedAt
                state { name }
                assignee { name }
                labels { nodes { name } }
              }
            }
          }`,
        }),
        signal: AbortSignal.timeout(12000),
      })
      if (!response.ok) throw new Error(`Linear API HTTP ${response.status}`)
      const payload = await response.json() as {
        data?: {
          issues?: {
            nodes?: {
              id: string
              identifier: string
              title: string
              description?: string
              url: string
              updatedAt: string
              state?: { name?: string }
              assignee?: { name?: string }
              labels?: { nodes?: { name?: string }[] }
            }[]
          }
        }
        errors?: { message?: string }[]
      }
      if (payload.errors?.length) throw new Error(payload.errors[0]?.message || t('Linear 查询失败'))
      const nodes = payload.data?.issues?.nodes ?? []
      const issues: InboxIssue[] = nodes.map(item => ({
        id: `linear-${item.id}`,
        provider: 'linear',
        number: item.identifier,
        title: item.title,
        body: (item.description ?? '').slice(0, 8000),
        url: item.url,
        state: item.state?.name ?? 'Open',
        labels: (item.labels?.nodes ?? []).map(l => l.name ?? '').filter(Boolean),
        author: item.assignee?.name ?? '',
        updatedAt: item.updatedAt,
        projectId: project.id,
      }))
      return { provider: 'linear', issues, note: issues.length ? '' : t('Linear 中没有活跃的未完成事项。') }
    } catch (error) {
      return {
        provider: 'linear',
        issues: [],
        note: t('读取 Linear 事项失败：{0}', { 0: error instanceof Error ? error.message : t('网络或凭据异常') }),
      }
    }
  }

  async commentGitHub(projectId: string, issueNumber: string, body: string, kind: InboxItemKind = 'issue'): Promise<{ ok: boolean; message: string }> {
    const project = this.store.project(projectId)
    const isPull = kind === 'pull_request'
    const num = issueNumber.replace(/^#/, '').trim()
    if (!/^\d+$/.test(num)) throw new Error(isPull ? t('无效的 Pull Request 编号。') : t('无效的 Issue 编号。'))
    const trimmed = body.trim().slice(0, 12000)
    if (!trimmed) throw new Error(t('评论内容不能为空。'))
    const ghCmd = this.store.setting('github.command')?.trim() || 'gh'
    const ghExecutable = await findExecutable(ghCmd)
    const recordAudit = () => {
      this.governance.recordAudit({
        sessionId: null,
        sessionTitle: null,
        projectId: project.id,
        agentId: null,
        kind: 'tool',
        action: isPull ? t('回写 GitHub Pull Request #{0}', { 0: num }) : t('回写 GitHub Issue #{0}', { 0: num }),
        target: `${project.name} #${num}`,
        outcome: 'passed',
        detail: trimmed.slice(0, 200),
      })
    }
    const successMessage = () => isPull
      ? t('已评论到 GitHub Pull Request #{0}。', { 0: num })
      : t('已评论到 GitHub Issue #{0}。', { 0: num })
    if (ghExecutable) {
      try {
        await exec(ghExecutable, [isPull ? 'pr' : 'issue', 'comment', num, '--body', trimmed], { cwd: project.path, timeout: 15000, windowsHide: true })
        recordAudit()
        return { ok: true, message: successMessage() }
      } catch {
        // Fall back to direct GitHub REST API.
      }
    }
    const repo = await this.resolveGitHubRepo(project.path)
    if (!repo) return { ok: false, message: t('当前项目未关联 github.com 远端仓库。') }
    const token = await this.resolveGitHubToken(project.path)
    if (!token) return { ok: false, message: t('回写评论需要 GitHub 认证，请配置 GitHub Token 或安装并登录 gh。') }
    try {
      const response = await fetch(`https://api.github.com/repos/${repo}/issues/${num}/comments`, {
        method: 'POST',
        headers: { ...this.githubHeaders(token), 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: trimmed }),
        signal: AbortSignal.timeout(12000),
      })
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          return { ok: false, message: t('GitHub 凭据无效或缺少写入权限，请更新 GitHub Token 后重试。') }
        }
        throw new Error(`GitHub API HTTP ${response.status}`)
      }
      recordAudit()
      return { ok: true, message: successMessage() }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : t('评论写入失败。') }
    }
  }

  async listGitHubComments(projectId: string, issueNumber: string, kind: InboxItemKind = 'issue'): Promise<{ comments: InboxComment[]; note: string }> {
    const project = this.store.project(projectId)
    const isPull = kind === 'pull_request'
    const num = issueNumber.replace(/^#/, '').trim()
    if (!/^\d+$/.test(num)) throw new Error(isPull ? t('无效的 Pull Request 编号。') : t('无效的 Issue 编号。'))
    const ghCmd = this.store.setting('github.command')?.trim() || 'gh'
    const ghExecutable = await findExecutable(ghCmd)
    if (ghExecutable) {
      try {
        const { stdout } = await exec(
          ghExecutable,
          [isPull ? 'pr' : 'issue', 'view', num, '--json', 'comments'],
          { cwd: project.path, timeout: 15000, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
        )
        const parsed = JSON.parse(stdout) as {
          comments?: {
            id?: string
            author?: { login?: string }
            body?: string
            createdAt?: string
            url?: string
          }[]
        }
        const comments: InboxComment[] = (parsed.comments ?? []).map((item, idx) => ({
          id: item.id || `gh-c-${num}-${idx}`,
          author: item.author?.login ?? '',
          body: (item.body ?? '').slice(0, 12000),
          createdAt: item.createdAt ?? '',
          url: item.url ?? '',
        }))
        return { comments, note: '' }
      } catch {
        // Fall back to direct GitHub REST API.
      }
    }
    const repo = await this.resolveGitHubRepo(project.path)
    if (!repo) return { comments: [], note: t('当前项目未关联 github.com 远端仓库。') }
    const token = await this.resolveGitHubToken(project.path)
    const apiUrl = `https://api.github.com/repos/${repo}/issues/${num}/comments?per_page=50`
    try {
      let response = await fetch(apiUrl, {
        headers: this.githubHeaders(token),
        signal: AbortSignal.timeout(12000),
      })
      if (response.status === 401 && token) {
        response = await fetch(apiUrl, {
          headers: this.githubHeaders(''),
          signal: AbortSignal.timeout(12000),
        })
      }
      if (!response.ok) throw new Error(`GitHub API HTTP ${response.status}`)
      const parsed = await response.json() as {
        id: number
        user?: { login?: string } | null
        body?: string | null
        created_at: string
        html_url: string
      }[]
      const comments: InboxComment[] = parsed.map(item => ({
        id: `gh-c-${item.id}`,
        author: item.user?.login ?? '',
        body: (item.body ?? '').slice(0, 12000),
        createdAt: item.created_at,
        url: item.html_url,
      }))
      return { comments, note: '' }
    } catch (error) {
      return { comments: [], note: t('读取评论失败：{0}', { 0: error instanceof Error ? error.message : t('网络或凭据异常') }) }
    }
  }

  async fetchIssueImage(projectId: string, rawUrl: string): Promise<{ dataUrl: string } | null> {
    const project = this.store.project(projectId)
    const allowedHosts = new Set([
      'github.com',
      'user-images.githubusercontent.com',
      'private-user-images.githubusercontent.com',
      'objects.githubusercontent.com',
      'raw.githubusercontent.com',
      'avatars.githubusercontent.com',
      'uploads.linear.app',
    ])
    const isAllowedOriginHost = (host: string) =>
      allowedHosts.has(host) || host.endsWith('.githubusercontent.com')
    const isAllowedRedirectHost = (host: string) =>
      isAllowedOriginHost(host) || /^github-production-user-asset-[a-z0-9-]+\.s3(?:\.[a-z0-9-]+)?\.amazonaws\.com$/.test(host)
    const parseAllowed = (value: string, allowS3AssetRedirect: boolean): URL | null => {
      try {
        const u = new URL(value)
        if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
        const host = u.hostname.toLowerCase()
        if (allowS3AssetRedirect ? isAllowedRedirectHost(host) : isAllowedOriginHost(host)) return u
        return null
      } catch {
        return null
      }
    }
    let current = parseAllowed(rawUrl, false)
    if (!current) return null
    const token = current.hostname.toLowerCase() === 'github.com' ? await this.resolveGitHubToken(project.path) : ''
    try {
      let response: Response | null = null
      for (let hops = 0; hops < 6; hops++) {
        const headers: Record<string, string> = { 'User-Agent': 'Kona-Desktop' }
        if (hops === 0 && token && current.hostname.toLowerCase() === 'github.com') {
          headers.Authorization = `Bearer ${token}`
        }
        response = await fetch(current.href, { headers, redirect: 'manual', signal: AbortSignal.timeout(12000) })
        if (hops === 0 && (response.status === 401 || response.status === 403) && headers.Authorization) {
          response = await fetch(current.href, { headers: { 'User-Agent': 'Kona-Desktop' }, redirect: 'manual', signal: AbortSignal.timeout(12000) })
        }
        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get('location')
          if (!location) return null
          const next = parseAllowed(new URL(location, current).href, true)
          if (!next) return null
          current = next
          continue
        }
        break
      }
      if (!response || !response.ok) return null
      const contentType = (response.headers.get('content-type') || '').split(';')[0]!.trim().toLowerCase()
      if (!contentType.startsWith('image/') || contentType === 'image/svg+xml') return null
      const maxBytes = 8 * 1024 * 1024
      const declared = Number(response.headers.get('content-length') || 0)
      if (declared > maxBytes) return null
      const buf = Buffer.from(await response.arrayBuffer())
      if (!buf.length || buf.length > maxBytes) return null
      return { dataUrl: `data:${contentType};base64,${buf.toString('base64')}` }
    } catch {
      return null
    }
  }
}
