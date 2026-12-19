import { t } from '../shared/i18n'
import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import type {
  AttachedProject,
  AttachProjectInput,
  InboxComment,
  InboxFetchResult,
  InboxIssue,
  InboxProvider,
  LocalIdea,
  LocalIdeaStatus,
  RemoteHost,
  RemoteHostInput,
  RemoteRepoInfo,
  SaveLocalIdeaInput,
} from '../shared/phase3'
import { findExecutable } from './agents/catalog'
import { githubRepository } from './github'
import { prepareWorkspace } from './workspace'
import type { PlatformGovernanceService } from './platform-governance'
import type { Store } from './store'

const exec = promisify(execFile)
const GITHUB_TOKEN_SETTING = 'phase3.github.token'
const LINEAR_KEY_SETTING = 'phase3.linear.api-key'
const LOCAL_IDEAS_KEY = 'phase3.local-ideas.v1'
const REMOTE_HOSTS_KEY = 'phase3.remote-hosts.v1'

function attachedKey(sessionId: string) {
  return `session.${sessionId}.attached-projects`
}

export class AttachedProjectsService {
  constructor(
    private readonly store: Store,
    private readonly governance: PlatformGovernanceService,
  ) {}

  list(sessionId: string): AttachedProject[] {
    this.store.session(sessionId)
    try {
      const raw = this.store.setting(attachedKey(sessionId))
      return raw ? JSON.parse(raw) as AttachedProject[] : []
    } catch {
      return []
    }
  }

  private save(sessionId: string, list: AttachedProject[]): void {
    this.store.setSetting(attachedKey(sessionId), JSON.stringify(list))
  }

  async attach(input: AttachProjectInput): Promise<AttachedProject[]> {
    const session = this.store.session(input.sessionId)
    const project = this.store.project(input.projectId)
    if (project.id === session.projectId) {
      throw new Error(t('该项目已是当前会话的主项目。'))
    }
    const current = this.list(input.sessionId)
    if (current.some(item => item.projectId === project.id)) {
      throw new Error(t('该项目已挂载到当前会话。'))
    }
    if (current.length >= 6) {
      throw new Error(t('单个会话最多附加 6 个关联项目。'))
    }

    let effectivePath = project.path
    let branch: string | null = null
    if (input.mode === 'worktree') {
      const ws = await prepareWorkspace(project.path, this.store.home, true)
      effectivePath = ws.cwd
      await this.governance.runWorktreeSetup(project.id, project.path, ws.cwd).catch(() => {})
      try {
        const out = await exec('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: ws.cwd, timeout: 6000, windowsHide: true })
        branch = out.stdout.trim() || null
      } catch {}
    }

    const entry: AttachedProject = {
      projectId: project.id,
      name: project.name,
      sourcePath: project.path,
      effectivePath,
      mode: input.mode,
      branch,
      attachedAt: Date.now(),
    }
    const next = [...current, entry]
    this.save(input.sessionId, next)
    this.governance.recordAudit({
      sessionId: session.id,
      sessionTitle: session.title,
      projectId: project.id,
      agentId: session.agentId,
      kind: 'worktree',
      action: input.mode === 'worktree' ? t('挂载多仓库联合 Worktree') : t('挂载只读参考项目'),
      target: `${project.name} (${effectivePath})`,
      outcome: 'passed',
      detail: branch ? t('分支 {0}', { 0: branch }) : t('只读参考目录（写入将被自动拦截）'),
    })
    return next
  }

  detach(sessionId: string, projectId: string): AttachedProject[] {
    this.store.session(sessionId)
    const next = this.list(sessionId).filter(item => item.projectId !== projectId)
    this.save(sessionId, next)
    return next
  }

  writableDirs(sessionId: string): string[] {
    return this.list(sessionId)
      .filter(item => item.mode === 'worktree')
      .map(item => item.effectivePath)
  }

  readOnlyDirs(sessionId: string): string[] {
    return this.list(sessionId)
      .filter(item => item.mode === 'readonly')
      .map(item => item.effectivePath)
  }

  isBlockedReadOnlyWrite(sessionId: string, targetPath: string): string | null {
    const clean = targetPath.trim()
    if (!clean) return null
    const resolvedTarget = resolve(clean)
    for (const ro of this.list(sessionId)) {
      if (ro.mode !== 'readonly') continue
      const root = resolve(ro.effectivePath)
      const rel = relative(root, resolvedTarget)
      if (!rel || (!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel))) {
        return ro.name
      }
    }
    return null
  }

  contextMarkdown(sessionId: string): string {
    const list = this.list(sessionId)
    if (!list.length) return ''
    const lines = list.map(item =>
      item.mode === 'worktree'
        ? t('- [可写联合 Worktree] {0}：`{1}`{2}', { 0: item.name, 1: item.effectivePath, 2: item.branch ? t('（分支 `{0}`）', { 0: item.branch }) : '' })
        : t('- [只读参考目录，严禁修改] {0}：`{1}`', { 0: item.name, 1: item.effectivePath }),
    )
    return t('### 附加多仓库与只读参考目录\n{0}', { 0: lines.join('\n') })
  }
}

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
      taskId: taskId !== undefined ? (taskId || null) : (status === 'promoted' ? prev.taskId : prev.taskId),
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
      const { stdout } = await exec('git', [...gitArgs, 'remote', 'get-url', 'origin'], { cwd, timeout: 5000, windowsHide: true })
      const repo = githubRepository(stdout.trim())
      if (repo) return repo
    } catch {}
    try {
      const { stdout } = await exec('git', [...gitArgs, 'remote'], { cwd, timeout: 5000, windowsHide: true })
      for (const name of stdout.split(/\r?\n/).map(line => line.trim()).filter(Boolean)) {
        try {
          const res = await exec('git', [...gitArgs, 'remote', 'get-url', name], { cwd, timeout: 5000, windowsHide: true })
          const repo = githubRepository(res.stdout.trim())
          if (repo) return repo
        } catch {}
      }
    } catch {}
    return null
  }

  private readGitCredentialToken(cwd: string): Promise<string> {
    return new Promise(resolveToken => {
      const child = spawn(
        'git',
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
      const finish = (value: string) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolveToken(value)
      }
      const timer = setTimeout(() => {
        try { child.kill() } catch {}
        finish('')
      }, 4000)
      child.stdout?.on('data', chunk => {
        if (out.length < 16384) out += String(chunk)
      })
      child.on('error', () => finish(''))
      child.on('close', code => {
        if (code !== 0) { finish(''); return }
        const line = out.split(/\r?\n/).find(item => item.startsWith('password='))
        finish(line ? line.slice('password='.length).trim() : '')
      })
      child.stdin?.end('protocol=https\nhost=github.com\n\n')
    })
  }

  private async resolveGitHubToken(cwd: string): Promise<string> {
    const saved = this.store.setting(GITHUB_TOKEN_SETTING)?.trim()
    if (saved) return saved
    const envToken = (process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '').trim()
    if (envToken) return envToken
    return this.readGitCredentialToken(cwd)
  }

  private githubHeaders(token: string): Record<string, string> {
    return {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Kona-Desktop',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }
  }

  private async fetchGitHubIssuesViaApi(project: { id: string; path: string }): Promise<InboxFetchResult> {
    const repo = await this.resolveGitHubRepo(project.path)
    if (!repo) {
      return {
        provider: 'github',
        issues: [],
        note: t('当前项目未关联 github.com 远端仓库，无法读取 GitHub Issues。'),
      }
    }
    const token = await this.resolveGitHubToken(project.path)
    const apiUrl = `https://api.github.com/repos/${repo}/issues?state=open&per_page=30&sort=updated&direction=desc`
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
            issues: [],
            note: t('GitHub API 已达到匿名限流，请配置 GitHub Token 或安装 gh 后重试。'),
          }
        }
        if (response.status === 401 || response.status === 403 || response.status === 404) {
          return {
            provider: 'github',
            issues: [],
            note: usedToken
              ? t('当前 GitHub 凭据无权访问 {0}，请核对仓库权限或更新 GitHub Token。', { 0: repo })
              : t('无法读取 {0} 的 Issues（若为私有仓库，请在本机 Git 登录或填写 GitHub Token）。', { 0: repo }),
          }
        }
        throw new Error(`GitHub API HTTP ${response.status}`)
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
      return { provider: 'github', issues, note: issues.length ? '' : t('当前仓库没有未关闭的 GitHub Issues。') }
    } catch (error) {
      return {
        provider: 'github',
        issues: [],
        note: t('直连 GitHub API 读取 Issues 失败：{0}', { 0: error instanceof Error ? error.message : t('网络或凭据异常') }),
      }
    }
  }

  async list(projectId: string, provider: InboxProvider): Promise<InboxFetchResult> {
    const project = this.store.project(projectId)
    if (provider === 'github') {
      const ghCmd = this.store.setting('github.command')?.trim() || 'gh'
      const ghExecutable = await findExecutable(ghCmd)
      if (ghExecutable) {
        try {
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
          return { provider: 'github', issues, note: issues.length ? '' : t('当前仓库没有未关闭的 GitHub Issues。') }
        } catch {
          // Fall back to direct GitHub REST API using git credential helper / saved token / public access.
        }
      }
      return this.fetchGitHubIssuesViaApi(project)
    }

    // Linear GraphQL API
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

  async commentGitHub(projectId: string, issueNumber: string, body: string): Promise<{ ok: boolean; message: string }> {
    const project = this.store.project(projectId)
    const num = issueNumber.replace(/^#/, '').trim()
    if (!/^\d+$/.test(num)) throw new Error(t('无效的 Issue 编号。'))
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
        action: t('回写 GitHub Issue #{0}', { 0: num }),
        target: `${project.name} #${num}`,
        outcome: 'passed',
        detail: trimmed.slice(0, 200),
      })
    }
    if (ghExecutable) {
      try {
        await exec(ghExecutable, ['issue', 'comment', num, '--body', trimmed], { cwd: project.path, timeout: 15000, windowsHide: true })
        recordAudit()
        return { ok: true, message: t('已评论到 GitHub Issue #{0}。', { 0: num }) }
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
      return { ok: true, message: t('已评论到 GitHub Issue #{0}。', { 0: num }) }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : t('评论写入失败。') }
    }
  }

  async listGitHubComments(projectId: string, issueNumber: string): Promise<{ comments: InboxComment[]; note: string }> {
    const project = this.store.project(projectId)
    const num = issueNumber.replace(/^#/, '').trim()
    if (!/^\d+$/.test(num)) throw new Error(t('无效的 Issue 编号。'))
    const ghCmd = this.store.setting('github.command')?.trim() || 'gh'
    const ghExecutable = await findExecutable(ghCmd)
    if (ghExecutable) {
      try {
        const { stdout } = await exec(
          ghExecutable,
          ['issue', 'view', num, '--json', 'comments'],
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

const SAFE_HOST_TOKEN = /^[a-zA-Z0-9._-]+$/

export class RemoteHostsService {
  constructor(private readonly store: Store) {}

  list(): RemoteHost[] {
    try {
      const raw = this.store.setting(REMOTE_HOSTS_KEY)
      return raw ? JSON.parse(raw) as RemoteHost[] : []
    } catch {
      return []
    }
  }

  private saveAll(list: RemoteHost[]): void {
    this.store.setSetting(REMOTE_HOSTS_KEY, JSON.stringify(list))
  }

  save(input: RemoteHostInput): RemoteHost[] {
    const name = input.name.trim().slice(0, 80)
    const host = input.host.trim().slice(0, 200)
    const user = input.user.trim().slice(0, 80)
    const port = Math.min(65535, Math.max(1, Math.round(Number(input.port) || 22)))
    const defaultPath = input.defaultPath.trim().slice(0, 500)
    if (!name || !host || !SAFE_HOST_TOKEN.test(host)) {
      throw new Error(t('请填写有效的主机名称与域名/IP（仅支持字母、数字、点、下划线和连字符）。'))
    }
    if (user && !SAFE_HOST_TOKEN.test(user)) {
      throw new Error(t('SSH 用户名包含非法字符。'))
    }
    const list = this.list()
    if (input.id) {
      const existing = list.find(item => item.id === input.id)
      if (existing) {
        existing.name = name
        existing.host = host
        existing.user = user
        existing.port = port
        existing.defaultPath = defaultPath
        this.saveAll(list)
        return list
      }
    }
    const entry: RemoteHost = {
      id: randomUUID(),
      name,
      host,
      user,
      port,
      defaultPath,
      lastProbe: null,
    }
    const next = [...list, entry].slice(0, 20)
    this.saveAll(next)
    return next
  }

  remove(id: string): RemoteHost[] {
    const next = this.list().filter(item => item.id !== id)
    this.saveAll(next)
    return next
  }

  async probe(id: string): Promise<RemoteHost> {
    const list = this.list()
    const target = list.find(item => item.id === id)
    if (!target) throw new Error(t('远程主机配置不存在。'))
    const destination = target.user ? `${target.user}@${target.host}` : target.host
    try {
      const { stdout } = await exec(
        'ssh',
        [
          '-o', 'BatchMode=yes',
          '-o', 'ConnectTimeout=6',
          '-o', 'StrictHostKeyChecking=accept-new',
          '-p', String(target.port),
          destination,
          'uname -srm && (git --version || true)',
        ],
        { timeout: 10000, windowsHide: true },
      )
      target.lastProbe = {
        ok: true,
        detail: stdout.trim().replace(/\s+/g, ' · ').slice(0, 300) || t('SSH 连通成功'),
        checkedAt: Date.now(),
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : t('SSH 连接失败')
      target.lastProbe = {
        ok: false,
        detail: msg.slice(0, 300),
        checkedAt: Date.now(),
      }
    }
    this.saveAll(list)
    return target
  }

  private quotePosix(value: string): string {
    return `'${value.replace(/'/g, `'\\''`)}'`
  }

  private async sshExec(host: RemoteHost, remoteCmd: string, timeout = 12000): Promise<string> {
    const destination = host.user ? `${host.user}@${host.host}` : host.host
    const { stdout } = await exec(
      'ssh',
      ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=6', '-o', 'StrictHostKeyChecking=accept-new', '-p', String(host.port), destination, remoteCmd],
      { timeout, maxBuffer: 2 * 1024 * 1024, windowsHide: true },
    )
    return stdout
  }

  async inspectRepo(hostId: string, remotePath?: string): Promise<RemoteRepoInfo> {
    const target = this.list().find(item => item.id === hostId)
    if (!target) throw new Error(t('远程主机配置不存在。'))
    const path = (remotePath?.trim() || target.defaultPath || '.').slice(0, 500)
    const q = this.quotePosix(path)
    const cmd = `cd ${q} && echo "BRANCH:$(git rev-parse --abbrev-ref HEAD)" && echo "COMMIT:$(git rev-parse --short HEAD)" && echo "DIRTY:$(git status --porcelain | wc -l)" && echo "WT_START" && git worktree list --porcelain`
    const out = await this.sshExec(target, cmd)
    let branch = '', commit = '', dirtyCount = 0
    const worktrees: { path: string; branch: string; commit: string }[] = []
    let inWt = false
    let cur: { path: string; branch: string; commit: string } | null = null
    for (const line of out.split(/\r?\n/)) {
      if (line.startsWith('BRANCH:')) branch = line.slice(7).trim()
      else if (line.startsWith('COMMIT:')) commit = line.slice(7).trim()
      else if (line.startsWith('DIRTY:')) dirtyCount = Number(line.slice(6).trim()) || 0
      else if (line === 'WT_START') inWt = true
      else if (inWt) {
        if (!line.trim()) { if (cur) { worktrees.push(cur); cur = null } }
        else if (line.startsWith('worktree ')) { if (cur) worktrees.push(cur); cur = { path: line.slice(9).trim(), branch: '', commit: '' } }
        else if (cur && line.startsWith('HEAD ')) cur.commit = line.slice(5).trim().slice(0, 8)
        else if (cur && line.startsWith('branch ')) cur.branch = line.slice(7).trim().replace(/^refs\/heads\//, '')
      }
    }
    if (cur) worktrees.push(cur)
    return { hostId, path, branch, commit, dirtyCount, worktrees }
  }

  async createWorktree(hostId: string, remotePath: string, name: string): Promise<{ path: string; branch: string }> {
    const target = this.list().find(item => item.id === hostId)
    if (!target) throw new Error(t('远程主机配置不存在。'))
    const slug = name.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48)
    if (!slug) throw new Error(t('请输入有效的 Worktree 名称（字母/数字/连字符）。'))
    const repoPath = (remotePath.trim() || target.defaultPath).slice(0, 500)
    if (!repoPath) throw new Error(t('请指定远程 Git 仓库路径。'))
    const branch = `kona/${slug}`
    const dest = `${repoPath.replace(/\/+$/, '')}-wt-${slug}`
    const cmd = `cd ${this.quotePosix(repoPath)} && git worktree add -b ${this.quotePosix(branch)} ${this.quotePosix(dest)} HEAD`
    await this.sshExec(target, cmd, 20000)
    return { path: dest, branch }
  }
}
