import { t } from '@kona/shared/i18n'
import { randomUUID } from 'node:crypto'
import type { PullRequestAuth, PullRequestContext, PullRequestInput, PullRequestPlan, PullRequestResult, PullRequest } from '@kona/shared/pull-requests'
import { GitHub, branchName, cleanGitCredentialAccount, githubRepository, pullRequestURL, readGhHostsAccount, readGitCredential } from './github'
import { remoteSnapshot } from './git/remotes'
import { git as command } from './git/command'
import type { Store } from './store'
import { findExecutable } from './agents/catalog'

const GITHUB_TOKEN_SETTING = 'phase3.github.token'

interface InternalPlan { view: PullRequestPlan; input: PullRequestInput; sessionId: string; actorId: number; cli: string; task: { id: string; revision: number } | null; target: string }
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const signature = (value: PullRequest) => JSON.stringify({ ...value, checkedAt: 0 })
export class PullRequests {
  private pending = new Map<string, { sessionId: string; abort: AbortController; plan: InternalPlan | null }>()
  private earlyCancelled = new Map<string, { sessionId: string; expires: number }>()
  constructor(private store: Store, private readonly fetchImpl: typeof fetch = fetch) {}
  private async detectAuth(cwd: string): Promise<{ command: string; installed: boolean; auth: PullRequestAuth }> {
    const rawConfigured = this.store.setting('github.command')?.trim() || ''
    const explicitCli = Boolean(rawConfigured && rawConfigured !== 'gh')
    const configured = rawConfigured || 'gh'
    const ghInstalled = Boolean(await findExecutable(configured))
    const savedToken = this.store.setting(GITHUB_TOKEN_SETTING)?.trim() || ''
    const hasSavedToken = Boolean(savedToken)
    if (explicitCli) {
      if (ghInstalled) {
        const hosts = await readGhHostsAccount()
        return { command: configured, installed: true, auth: { ready: true, source: 'gh', account: hosts.user, ghInstalled: true, hasSavedToken, explicitCli: true } }
      }
      if (hasSavedToken) {
        return { command: configured, installed: true, auth: { ready: true, source: 'token', account: null, ghInstalled: false, hasSavedToken: true, explicitCli: true } }
      }
      return { command: configured, installed: false, auth: { ready: false, source: 'none', account: null, ghInstalled: false, hasSavedToken: false, explicitCli: true } }
    }
    if (ghInstalled) {
      const hosts = await readGhHostsAccount()
      if (hosts.configured) {
        return { command: configured, installed: true, auth: { ready: true, source: 'gh', account: hosts.user, ghInstalled: true, hasSavedToken, explicitCli: false } }
      }
    }
    if (hasSavedToken) {
      return { command: configured, installed: true, auth: { ready: true, source: 'token', account: null, ghInstalled, hasSavedToken: true, explicitCli: false } }
    }
    const envToken = (process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '').trim()
    if (envToken) {
      return { command: configured, installed: true, auth: { ready: true, source: 'env', account: null, ghInstalled, hasSavedToken: false, explicitCli: false } }
    }
    const gitCred = await readGitCredential(cwd)
    if (gitCred?.password) {
      return {
        command: configured,
        installed: true,
        auth: { ready: true, source: 'git', account: cleanGitCredentialAccount(gitCred.username), ghInstalled, hasSavedToken: false, explicitCli: false },
      }
    }
    return {
      command: configured,
      installed: ghInstalled,
      auth: { ready: false, source: 'none', account: null, ghInstalled, hasSavedToken: false, explicitCli: false },
    }
  }
  async context(id: string): Promise<PullRequestContext> {
    const session = this.store.session(id), value = await remoteSnapshot(session.cwd), task = this.store.tasks.forSession(id)
    const detected = await this.detectAuth(session.cwd)
    const parse = (values: string[]) => values.length === 1 ? githubRepository(values[0]!) : null
    const remotes = [] as PullRequestContext['remotes']
    for (const remote of value.view.remotes) {
      let fetch: string | null = null
      try { fetch = parse((await command(value.view.root, ['remote', 'get-url', '--all', '--', remote.name])).toString().trimEnd().split('\n')) } catch {}
      remotes.push({ name: remote.name, fetch, push: parse(value.pushUrls.get(remote.name) ?? []) })
    }
    return { revision: value.view.revision, root: value.view.root, currentRef: value.view.currentRef, branches: value.view.branches.filter(branch => !branch.remote).map(({ ref, oid, name }) => ({ ref, oid, name })), remotes, command: detected.command, installed: detected.installed, auth: detected.auth, task: task ? { id: task.id, revision: task.revision, title: task.title } : null, linked: task ? this.store.pullRequests.list(task.id) : [] }
  }
  async configure(command: string) {
    const github = await GitHub.open(command, this.store.home), actor = await github.actor()
    this.store.setSetting('github.command', github.command); this.close()
    return actor.login
  }
  private async connect(id: string, signal?: AbortSignal): Promise<{ github: GitHub; actor: { id: number; login: string } }> {
    const cwd = this.store.session(id).cwd
    const rawConfigured = this.store.setting('github.command')?.trim() || ''
    const explicitCli = Boolean(rawConfigured && rawConfigured !== 'gh')
    const configured = rawConfigured || 'gh'
    const savedToken = this.store.setting(GITHUB_TOKEN_SETTING)?.trim() || ''
    if (explicitCli) {
      if (await findExecutable(configured)) {
        const github = await GitHub.open(configured, cwd)
        return { github, actor: await github.actor(signal) }
      }
      if (savedToken) {
        const github = GitHub.fromToken(savedToken, 'token', this.fetchImpl)
        return { github, actor: await github.actor(signal) }
      }
      const github = await GitHub.open(configured, cwd)
      return { github, actor: await github.actor(signal) }
    }
    const ghInstalled = Boolean(await findExecutable(configured))
    const hosts = ghInstalled ? await readGhHostsAccount() : { configured: false, user: null }
    if (ghInstalled && hosts.configured) {
      try {
        const github = await GitHub.open(configured, cwd)
        return { github, actor: await github.actor(signal) }
      } catch (cause) {
        if (signal?.aborted) throw cause
        const envToken = (process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '').trim()
        const gitCred = (!savedToken && !envToken) ? await readGitCredential(cwd) : null
        const fallbackToken = savedToken || envToken || gitCred?.password || ''
        if (!fallbackToken) throw cause
        const source = savedToken ? 'token' : envToken ? 'env' : 'git'
        const github = GitHub.fromToken(fallbackToken, source, this.fetchImpl)
        return { github, actor: await github.actor(signal) }
      }
    }
    if (savedToken) {
      const github = GitHub.fromToken(savedToken, 'token', this.fetchImpl)
      return { github, actor: await github.actor(signal) }
    }
    const envToken = (process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '').trim()
    if (envToken) {
      const github = GitHub.fromToken(envToken, 'env', this.fetchImpl)
      return { github, actor: await github.actor(signal) }
    }
    const gitCred = await readGitCredential(cwd)
    if (gitCred?.password) {
      const github = GitHub.fromToken(gitCred.password, 'git', this.fetchImpl)
      return { github, actor: await github.actor(signal) }
    }
    if (ghInstalled) {
      const github = await GitHub.open(configured, cwd)
      return { github, actor: await github.actor(signal) }
    }
    throw new Error(t('未检测到本机 GitHub 登录。请先在本机登录 Git / GitHub CLI，或在上方填写 GitHub Token。'))
  }
  private validate(input: PullRequestInput) {
    if (!/^[a-f0-9]{64}$/.test(input.revision)) throw new Error(t('仓库版本无效，请刷新。'))
    if (input.kind === 'link') { pullRequestURL(input.url); return }
    if (!input.ref.startsWith('refs/heads/') || !/^[a-f0-9]{40}$/.test(input.tip) || !input.title.trim() || input.title.length > 256 || input.body.length > 60000 || /[\0\r\n]/.test(input.title) || input.body.includes('\0')) throw new Error(t('PR 标题、说明或本地提交不兼容。'))
    branchName(input.ref.slice(11)); branchName(input.headBranch); if (input.baseBranch) branchName(input.baseBranch)
  }
  private task(id: string) { const task = this.store.tasks.forSession(id); return task ? { id: task.id, revision: task.revision } : null }
  private checkTask(id: string, task: InternalPlan['task']) { if (JSON.stringify(this.task(id)) !== JSON.stringify(task)) throw new Error(t('任务或会话关联已变化，请重新检查 PR。')) }
  private async inspect(id: string, input: PullRequestInput, signal?: AbortSignal): Promise<InternalPlan> {
    this.validate(input)
    const context = await this.context(id)
    if (context.revision !== input.revision) throw new Error(t('分支或远程配置已变化，请刷新后检查 PR。'))
    const { github, actor } = await this.connect(id, signal), task = this.task(id)
    const view: PullRequestPlan = { id: randomUUID(), kind: input.kind, actor: actor.login, expiresAt: Date.now() + 300000, taskTitle: context.task?.title ?? null, baseRepo: '', headRepo: '', baseBranch: '', headBranch: '', baseOid: '', headOid: '', title: '', body: '', draft: true, ahead: null, existing: [], blocked: null, attemptId: null, pullRequest: null }
    let target = ''
    if (input.kind === 'link') {
      if (!task) throw new Error(t('关联 PR 需要当前会话属于一个任务。'))
      const url = pullRequestURL(input.url)
      if (!context.remotes.some(remote => [remote.fetch, remote.push].some(repo => repo && same(repo, url.repo)))) throw new Error(t('这个 PR 的仓库不属于当前项目已配置的 GitHub 远程。'))
      const pr = await github.pull(url.repo, url.number, signal)
      Object.assign(view, { baseRepo: pr.baseRepo, headRepo: pr.headRepo, baseBranch: pr.baseBranch, headBranch: pr.headBranch, baseOid: pr.baseOid, headOid: pr.headOid, title: pr.title, draft: pr.draft, pullRequest: pr })
    } else {
      const headName = context.remotes.find(remote => remote.name === input.headRemote)?.push, baseName = context.remotes.find(remote => remote.name === input.baseRemote)?.fetch
      if (!headName || !baseName) throw new Error(t('请选择可解析的 GitHub 来源推送远程和目标获取远程。'))
      if (!context.branches.some(branch => branch.ref === input.ref && branch.oid === input.tip)) throw new Error(t('所选本地分支已变化。'))
      const [head, base] = await Promise.all([github.repository(headName, signal), github.repository(baseName, signal)])
      if (head.archived || base.archived || !head.push) throw new Error(t('仓库已归档、禁用或当前账号没有来源仓库写入权限。'))
      if (head.network !== base.network) throw new Error(t('来源与目标不属于同一个 GitHub fork 网络。'))
      const baseBranch = input.baseBranch || base.defaultBranch
      if (head.id === base.id && input.headBranch === baseBranch) throw new Error(t('来源分支和目标分支相同。'))
      const [headOid, baseOid] = await Promise.all([github.branch(head.name, input.headBranch, signal), github.branch(base.name, baseBranch, signal)])
      if (headOid !== input.tip) throw new Error(t('来源远端分支与所选本地提交不同，请先推送正确的分支，再检查 PR。'))
      const existing = await github.existing(base.name, head.name, input.headBranch, baseBranch, signal)
      target = JSON.stringify([base.id, head.id, baseBranch, input.headBranch])
      const attemptId = this.store.pullRequests.pending(target)
      const compare = await github.api(`repos/${base.name}/compare/${baseOid}...${headOid}?per_page=1`, undefined, signal)
      if (compare.base_commit?.sha !== baseOid || !Number.isSafeInteger(compare.ahead_by) || compare.ahead_by < 0 || !['ahead', 'behind', 'diverged', 'identical'].includes(compare.status)) throw new Error(t('GitHub 比较结果无法核对。'))
      Object.assign(view, { baseRepo: base.name, headRepo: head.name, baseBranch, headBranch: input.headBranch, baseOid, headOid, title: input.title.trim(), body: input.body, draft: input.draft, ahead: compare.ahead_by, existing, attemptId })
      if (existing.length) view.blocked = t('已有相同来源和目标的开放 PR，可核对后关联。')
      else if (attemptId) view.blocked = t('上次创建结果尚未确认。请先在 GitHub 核对，避免重复创建。')
      else if (!compare.ahead_by) view.blocked = t('来源分支没有可提交到目标的新增提交。')
      const [latestHead, latestBase] = await Promise.all([github.branch(head.name, input.headBranch, signal), github.branch(base.name, baseBranch, signal)])
      if (headOid !== latestHead || baseOid !== latestBase) throw new Error(t('检查期间远端分支已变化，请重新检查。'))
    }
    this.checkTask(id, task)
    if ((await remoteSnapshot(this.store.session(id).cwd)).view.revision !== input.revision) throw new Error(t('检查期间本地分支或远程配置已变化。'))
    if (signal?.aborted) throw new Error(t('PR 检查已取消。'))
    return { view, input: { ...input }, sessionId: id, actorId: actor.id, cli: github.fingerprint, task, target }
  }
  async prepare(id: string, requestId: string, input: PullRequestInput): Promise<PullRequestPlan> {
    for (const [key, value] of this.earlyCancelled) if (value.expires <= Date.now()) this.earlyCancelled.delete(key)
    if (this.earlyCancelled.get(requestId)?.sessionId === id) { this.earlyCancelled.delete(requestId); throw new Error(t('PR 检查已取消。')) }
    if (this.pending.has(requestId)) throw new Error(t('检查标识已使用。'))
    for (const [key, value] of this.pending) if (value.sessionId === id || value.plan && value.plan.view.expiresAt < Date.now()) { value.abort.abort(); this.pending.delete(key) }
    if (this.pending.size >= 16) throw new Error(t('待确认 PR 过多，请先关闭已有检查。'))
    const pending = { sessionId: id, abort: new AbortController(), plan: null as InternalPlan | null }; this.pending.set(requestId, pending)
    try {
      const plan = await this.inspect(id, input, pending.abort.signal)
      if (this.pending.get(requestId) !== pending || pending.abort.signal.aborted) throw new Error(t('PR 检查已取消。'))
      pending.plan = plan; return plan.view
    } catch (error) { if (this.pending.get(requestId) === pending) this.pending.delete(requestId); throw error }
  }
  discard(id: string, requestId: string) {
    const entry = [...this.pending].find(([key, value]) => value.sessionId === id && (key === requestId || value.plan?.view.id === requestId))
    if (entry) { entry[1].abort.abort(); this.pending.delete(entry[0]) }
    else { if (this.earlyCancelled.size >= 64) this.earlyCancelled.delete(this.earlyCancelled.keys().next().value!); this.earlyCancelled.set(requestId, { sessionId: id, expires: Date.now() + 300000 }) }
  }
  private link(plan: InternalPlan, pr: PullRequest): boolean {
    if (!plan.task) return false
    try { this.store.pullRequests.link(plan.task.id, plan.task.revision, plan.sessionId, pr); return true } catch { return false }
  }
  async apply(id: string, planId: string): Promise<PullRequestResult> {
    const entry = [...this.pending].find(([, value]) => value.sessionId === id && value.plan?.view.id === planId), old = entry?.[1].plan
    if (!entry || !old) throw new Error(t('PR 确认已失效，请重新检查。'))
    this.pending.delete(entry[0])
    if (old.view.expiresAt <= Date.now() || old.view.blocked) throw new Error(old.view.blocked || t('PR 检查已过期。'))
    const latest = await this.inspect(id, old.input), clean = (plan: PullRequestPlan) => JSON.stringify({ ...plan, id: '', expiresAt: 0, pullRequest: plan.pullRequest ? signature(plan.pullRequest) : null })
    if (old.actorId !== latest.actorId || old.cli !== latest.cli || clean(old.view) !== clean(latest.view) || JSON.stringify(old.task) !== JSON.stringify(latest.task)) throw new Error(t('账号、分支、PR 或任务已变化，请重新检查。'))
    if (old.view.expiresAt <= Date.now()) throw new Error(t('PR 检查已过期。'))
    if (old.input.kind === 'link') {
      const linked = this.link(old, latest.view.pullRequest!)
      if (!linked) throw new Error(t('任务关联未保存，请重新检查。'))
      return { status: 'linked', pullRequest: latest.view.pullRequest, linked: true, message: t('PR 已关联到任务，任务验收状态保持不变。') }
    }
    const { github, actor } = await this.connect(id), v = old.view
    if (github.fingerprint !== old.cli || actor.id !== old.actorId) throw new Error(t('GitHub 工具或账号已变化，请重新检查。'))
    this.store.pullRequests.start(v.id, id, old.target)
    let created: PullRequest
    try {
      const response = await github.api(`repos/${v.baseRepo}/pulls`, { title: v.title, body: v.body, head: `${v.headRepo.split('/')[0]}:${v.headBranch}`, head_repo: v.headRepo.split('/')[1], base: v.baseBranch, draft: v.draft, maintainer_can_modify: false })
      created = github.parsePull(v.baseRepo, response)
    } catch { return { status: 'uncertain', pullRequest: null, linked: false, message: t('未能确认 PR 创建结果。已保存待核对记录，请在 GitHub 核对或重新检查已有 PR；不会自动再次创建。') } }
    if (!same(created.headRepo, v.headRepo) || created.headBranch !== v.headBranch || created.baseBranch !== v.baseBranch) return { status: 'uncertain', pullRequest: created, linked: false, message: t('GitHub 返回的 PR 目标与预览不同，请在 GitHub 核对。') }
    this.store.pullRequests.resolve(old.target)
    const linked = this.link(old, created), moved = created.headOid !== v.headOid || created.baseOid !== v.baseOid
    return { status: 'created', pullRequest: created, linked, message: t('PR 已创建{0}。{1}', { 0: linked ? t('并关联到任务') : old.task ? t('，任务关联未保存，请重新关联') : '', 1: moved ? t('创建期间分支已变化，请在 GitHub 核对实际提交。') : '' }) }
  }
  acknowledge(id: string, attemptId: string) { this.store.session(id); this.store.pullRequests.acknowledge(attemptId, id); for (const [key, value] of this.pending) if (value.sessionId === id) { value.abort.abort(); this.pending.delete(key) } }
  close() { for (const value of this.pending.values()) value.abort.abort(); this.pending.clear(); this.earlyCancelled.clear() }
}
