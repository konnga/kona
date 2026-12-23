import { t } from '@kona/shared/i18n'
import { randomUUID } from 'node:crypto'
import type { AgentId } from '@kona/shared/protocol'
import type { NativeAccountAgent, NativeAccountStatus } from '@kona/shared/agent-setup'
import { isWorkbuddyAgent, type WorkbuddyRuntimeCredential } from '@kona/shared/workbuddy-runtime'
import type { WorkbuddyAgent } from '@kona/shared/workbuddy-account'
import type { AgentProfiles } from './agent-profiles'
import type { Launch } from './agents/driver'
import { NativeAccountLogin, readNativeAccount } from './agents/native-account'
import { prepareDshNativeProviderPatch } from './agents/dsh-providers'
import { prepareWorkbuddyRuntime, workbuddyCredentialSchema, workbuddyEnvironment } from './agents/workbuddy'

interface AccountHost {
  changed(): void
  invalidateChecks(id: AgentId): void
  assertWorkbuddyIdle(id: WorkbuddyAgent): void
  releaseDrivers(id: AgentId, keepRunning: boolean): Promise<void>
}
interface AccountRead { abort: AbortController; done: Promise<NativeAccountStatus> }
interface LoginStart { cancelled: boolean; done: Promise<void> }
interface LoginJob { login: NativeAccountLogin; done: Promise<void> }
export interface AccountSelection { agentId: AgentId; profileId: string; revision: string }
export interface AgentLaunch {
  agentId: AgentId
  profileId: string
  command: string
  cwd: string
  model?: string
  nativeId?: string | null
  probe?: boolean
}

/** Account operations own their cancellation and results; Manager owns cross-feature admission. */
export class AgentAccounts {
  private statuses = new Map<string, NativeAccountStatus>()
  private revisions = new Map<string, string>()
  private reads = new Map<string, AccountRead>()
  private starting = new Map<NativeAccountAgent, LoginStart>()
  private logins = new Map<NativeAccountAgent, LoginJob>()
  private workbuddy = new Map<string, WorkbuddyRuntimeCredential>()
  private stopping = false
  private stopJob: Promise<void> | undefined

  constructor(private home: string, private profiles: AgentProfiles, private host: AccountHost) {}

  status(id: string) { return this.statuses.get(id) }
  clearStatus(id: string) { this.statuses.delete(id) }
  revision(id: string) { return this.revisions.get(id) ?? '' }
  reading(id?: string) { return id === undefined ? this.reads.size > 0 : this.reads.has(id) }
  waitForRead(id: string) { return this.reads.get(id)?.done }
  signingIn(id?: string) {
    return id === undefined ? this.starting.size + this.logins.size > 0
      : this.starting.has(id as NativeAccountAgent) || this.logins.has(id as NativeAccountAgent)
  }
  activeCount() { return this.reads.size + this.starting.size + this.logins.size }
  selection(agentId: AgentId): AccountSelection {
    return { agentId, profileId: this.profiles.selected(agentId), revision: this.revision(agentId) }
  }
  isCurrent(selection: AccountSelection) {
    return this.profiles.selected(selection.agentId) === selection.profileId && this.revision(selection.agentId) === selection.revision
  }
  assertCurrent(selection: AccountSelection) {
    if (!this.isCurrent(selection)) throw new Error(t('账号配置已变化，请重新操作。'))
  }
  invalidate(id: AgentId) {
    this.revisions.set(id, randomUUID())
    this.host.invalidateChecks(id)
  }
  private assertOpen() { if (this.stopping) throw new Error(t('后台正在退出')) }
  private update(id: NativeAccountAgent, status: NativeAccountStatus) {
    this.statuses.set(id, status)
    this.host.changed()
  }

  read(id: NativeAccountAgent, command: string): Promise<NativeAccountStatus> {
    this.assertOpen()
    if (this.signingIn(id)) return Promise.resolve(this.status(id) ?? { state: 'signing-in', detail: t('正在启动登录。'), checkedAt: Date.now() })
    const pending = this.reads.get(id)
    if (pending) return pending.done
    const selection = this.selection(id), abort = new AbortController()
    const done = this.profiles.environment(selection.profileId).then(env => readNativeAccount(id, command, this.home, env, abort.signal)).then(status => {
      if (!this.stopping && this.isCurrent(selection)) {
        const old = this.status(id)
        if (old && old.state !== status.state) this.invalidate(id)
        this.update(id, status)
      }
      return status
    }).finally(() => { this.reads.delete(id) })
    this.reads.set(id, { abort, done })
    return done
  }

  signIn(id: NativeAccountAgent, command: string): Promise<void> {
    this.assertOpen()
    if (this.signingIn(id)) throw new Error(t('此 Agent 正在登录，请完成或取消后继续。'))
    this.invalidate(id)
    const selection = this.selection(id)
    const start: LoginStart = { cancelled: false, done: Promise.resolve() }
    // Reserve the slot before the first await so cancellation includes environment preparation.
    this.starting.set(id, start)
    this.update(id, { state: 'signing-in', detail: t('等待原生登录完成。'), checkedAt: Date.now() })
    start.done = Promise.resolve().then(async () => {
      const env = await this.profiles.environment(selection.profileId)
      if (this.stopping || start.cancelled) return
      this.assertCurrent(selection)
      await this.host.releaseDrivers(id, false)
      if (this.stopping || start.cancelled) return
      this.assertCurrent(selection)
      const login = new NativeAccountLogin(id, command, this.home, status => {
        if (!this.stopping && !start.cancelled && this.isCurrent(selection)) this.update(id, status)
      }, env)
      const done = login.done.then(status => {
        if (!this.stopping && this.isCurrent(selection)) { this.update(id, status); this.invalidate(id) }
      }).finally(() => { this.logins.delete(id); this.host.changed() })
      this.logins.set(id, { login, done })
    }).catch(error => {
      if (!this.stopping && !start.cancelled && this.isCurrent(selection)) this.update(id, { state: 'error', detail: t('无法启动登录，请检查账号配置后重试。'), checkedAt: Date.now() })
      throw error
    }).finally(() => { this.starting.delete(id); this.host.changed() })
    return start.done
  }

  async cancel(id: NativeAccountAgent): Promise<void> {
    const start = this.starting.get(id), job = this.logins.get(id)
    const revision = this.revision(id)
    if (start) start.cancelled = true
    if (job) await job.login.cancel()
    await Promise.allSettled([...(start ? [start.done] : []), ...(job ? [job.done] : [])])
    if (this.revision(id) === revision && this.status(id)?.state === 'signing-in') this.update(id, { state: 'unknown', detail: t('登录已取消。'), checkedAt: Date.now() })
  }

  private workbuddyKey(id: WorkbuddyAgent, profileId: string) { return profileId ? `${id}:${profileId}` : id }
  workbuddyCredential(id: WorkbuddyAgent, profileId: string) { return this.workbuddy.get(this.workbuddyKey(id, profileId)) }
  async setWorkbuddyCredential(id: WorkbuddyAgent, value: unknown, profileId: string): Promise<void> {
    this.assertOpen()
    if (profileId && this.profiles.get(profileId).agentId !== id) throw new Error(t('账号不属于此 Agent。'))
    const key = this.workbuddyKey(id, profileId)
    const auth = value === null ? null : workbuddyCredentialSchema.parse(value)
    const previous = this.workbuddy.get(key)
    const identityChanged = !auth || !!previous && (auth.uid !== previous.uid || auth.enterpriseId !== previous.enterpriseId || auth.domain !== previous.domain)
    if (identityChanged) this.host.assertWorkbuddyIdle(id)
    if (!previous || identityChanged) this.invalidate(id)
    if (auth) this.workbuddy.set(key, auth)
    else this.workbuddy.delete(key)
    if (previous?.access !== auth?.access) await this.host.releaseDrivers(id, true)
  }

  async launch(input: AgentLaunch): Promise<Launch> {
    this.assertOpen()
    const { agentId, profileId, command, cwd, model = '', nativeId = null, probe = false } = input
    const profile = profileId ? this.profiles.get(profileId) : null
    if (profile && profile.agentId !== agentId) throw new Error(t('账号与 Agent 不匹配。'))
    const launch: Launch = { command, cwd, nativeId, model: model || this.profiles.model(profileId), env: await this.profiles.environment(profileId, true), ...(probe ? { probe: true } : {}) }
    if (agentId === 'dsh' && profile?.kind !== 'api' && !launch.env?.KONA_DSH_PATCH) {
      const patchPath = await prepareDshNativeProviderPatch(this.home, launch.env)
      if (patchPath) launch.env = { ...launch.env, KONA_DSH_PATCH: patchPath }
    }
    if (isWorkbuddyAgent(agentId) && profile?.kind !== 'api') {
      const auth = this.workbuddyCredential(agentId, profileId)
      if (!auth) throw new Error(t('请先登录对应版本的 WorkBuddy 账号。'))
      const home = profile ? this.profiles.home(profile) : undefined
      launch.env = workbuddyEnvironment(agentId, await prepareWorkbuddyRuntime(home ?? this.home, agentId, home), auth)
    }
    this.assertOpen()
    return launch
  }

  /** Stop account jobs first; retain credentials until all Agent/history consumers have drained. */
  stop(): Promise<void> {
    if (this.stopJob) return this.stopJob
    this.stopping = true
    for (const read of this.reads.values()) read.abort.abort()
    const ids = new Set([...this.starting.keys(), ...this.logins.keys()])
    this.stopJob = Promise.allSettled([
      ...[...ids].map(id => this.cancel(id)),
      ...[...this.reads.values()].map(read => read.done),
    ]).then(() => {})
    return this.stopJob
  }
  async close(): Promise<void> {
    await this.stop()
    this.workbuddy.clear()
    this.statuses.clear()
    this.revisions.clear()
  }
}
