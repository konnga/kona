import { mkdir, writeFile, readFile, realpath, lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { AgentId } from '../shared/protocol'
import type { AgentProfile } from '../shared/agent-profiles'
import type { Store } from './store'
export const profileSchema = z.object({ id: z.string().uuid(), agentId: z.enum(['codex', 'claude', 'pi', 'dsh', 'workbuddy', 'workbuddy-ai']), name: z.string().trim().min(1).max(80), kind: z.enum(['native','api']), endpoint: z.string().max(2000), model: z.string().max(200), createdAt: z.number().finite() }).strict()
export function validateProfile(input: unknown): AgentProfile {
  const value = profileSchema.parse(input)
  if (value.kind === 'native' && !['codex','claude','workbuddy','workbuddy-ai'].includes(value.agentId)) throw new Error('此 Agent 请使用 API 配置或原生环境。')
  if (value.kind === 'api') {
    if (value.agentId === 'workbuddy' || value.agentId === 'workbuddy-ai') throw new Error('WorkBuddy 请选择独立登录账号。')
    const url = new URL(value.endpoint)
    if (url.username || url.password || url.search || url.hash || !['https:','http:'].includes(url.protocol) || url.protocol === 'http:' && !['localhost','127.0.0.1','[::1]'].includes(url.hostname)) throw new Error('服务地址须为 HTTPS，或本机 HTTP，且不能包含凭据或查询参数。')
    if (!value.model.trim() || /[\p{Cc}\p{Cf}]/u.test(value.model)) throw new Error('请填写有效模型名称。')
    value.endpoint = url.href.replace(/\/$/, '')
  } else { value.endpoint = ''; value.model = '' }
  return value
}
export class AgentProfiles {
  private secrets = new Map<string, string>()
  private adding: Promise<unknown> = Promise.resolve()
  constructor(private store: Store) {}
  list(id: AgentId) { return { profiles: this.all().filter(profile => profile.agentId === id), selectedId: this.selected(id) } }
  all(): AgentProfile[] { return JSON.parse(this.store.setting('agent-profiles') ?? '[]').map(validateProfile) }
  selected(id: AgentId) { return this.store.setting(`agent.${id}.profile`) ?? '' }
  get(id: string) { const profile = this.all().find(profile => profile.id === id); if (!profile) throw new Error('账号配置不存在。'); return profile }
  add(input: unknown): Promise<AgentProfile> {
    const job = this.adding.then(() => this.addOne(input))
    this.adding = job.catch(() => {}); return job
  }
  private async addOne(input: unknown) {
    const profile = validateProfile(input), all = this.all()
    if (all.length >= 100 || all.some(p => p.id === profile.id)) throw new Error('账号配置已存在或数量达到上限。')
    await this.prepare(profile)
    this.store.setSetting('agent-profiles', JSON.stringify([...this.all(), profile])); return profile
  }
  select(id: AgentId, profileId: string) { if (profileId && this.get(profileId).agentId !== id) throw new Error('账号不属于此 Agent。'); this.store.setSetting(`agent.${id}.profile`, profileId) }
  bind(sessionId: string, profileId?: string) { const session = this.store.session(sessionId), id = profileId ?? this.selected(session.agentId); if (id && this.get(id).agentId !== session.agentId) throw new Error('账号与会话不匹配。'); this.store.setSetting(`session.${sessionId}.profile`, id) }
  bound(sessionId: string) { return this.store.setting(`session.${sessionId}.profile`) ?? '' }
  remove(agentId: AgentId, id: string) {
    if (this.get(id).agentId !== agentId) throw new Error('账号不属于此 Agent。')
    if (this.store.sessions().some(s => this.bound(s.id) === id)) throw new Error('此账号仍被会话使用，请保留它以继续读取原生历史。')
    this.store.setSetting('agent-profiles', JSON.stringify(this.all().filter(p => p.id !== id)))
    if (this.selected(agentId) === id) this.select(agentId, '')
    this.secrets.delete(id)
  }
  secret(id: string, value: string) { if (this.get(id).kind !== 'api' || !value || value.length > 32768 || /[\r\n\0]/.test(value)) throw new Error('模型密钥无效。'); this.secrets.set(id, value) }
  home(profile: AgentProfile) { return join(this.store.home, 'accounts', profile.id) }
  async prepare(profile: AgentProfile) {
    const root = join(this.store.home, 'accounts'), home = this.home(profile)
    await mkdir(root, { recursive: true, mode: 0o700 })
    if ((await lstat(root)).isSymbolicLink()) throw new Error('账号目录不能是软链接。')
    await mkdir(home, { recursive: true, mode: 0o700 })
    if ((await lstat(home)).isSymbolicLink() || await realpath(home) !== join(await realpath(root), profile.id)) throw new Error('账号目录已变化。')
    if (profile.kind !== 'api') return
    const save = async (name: string, data: string) => {
      const path = join(home, name)
      try { const old = await readFile(path, 'utf8'); if (old !== data) throw new Error('账号配置文件发生变化，请新增配置。') }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; await writeFile(path, data, { flag: 'wx', mode: 0o600 }) }
    }
    if (profile.agentId === 'codex') await save('config.toml', `model = ${JSON.stringify(profile.model)}\nmodel_provider = "kona"\n[model_providers.kona]\nname = "Kona configured provider"\nbase_url = ${JSON.stringify(profile.endpoint)}\nenv_key = "KONA_MODEL_KEY"\nwire_api = "responses"\n`)
    if (profile.agentId === 'pi') await save('models.json', JSON.stringify({ providers: { kona: { baseUrl: profile.endpoint, api: 'openai-completions', apiKey: '$KONA_MODEL_KEY', models: [{ id: profile.model, name: profile.model, reasoning: false, input: ['text'], contextWindow: 32000, maxTokens: 4096 }] } } }))
  }
  async environment(id: string, needSecret = false): Promise<NodeJS.ProcessEnv> {
    if (!id) return {}
    const profile = this.get(id); await this.prepare(profile); const home = this.home(profile)
    const env: NodeJS.ProcessEnv = profile.agentId === 'codex' ? { CODEX_HOME: home } : profile.agentId === 'claude' ? { CLAUDE_CONFIG_DIR: home } : profile.agentId === 'pi' ? { PI_CODING_AGENT_DIR: home } : profile.agentId === 'dsh' ? { DSH_HOME: home } : profile.agentId === 'workbuddy' ? { WORKBUDDY_CONFIG_DIR: home } : { WORKBUDDY_AI_CONFIG_DIR: home }
    if (profile.kind === 'native') { if (profile.agentId === 'claude') Object.assign(env, { ANTHROPIC_AUTH_TOKEN: '', ANTHROPIC_API_KEY: '', CLAUDE_CODE_OAUTH_TOKEN: '', ANTHROPIC_BASE_URL: '' }); if (profile.agentId === 'codex') Object.assign(env, { OPENAI_API_KEY: '', OPENAI_BASE_URL: '' }); return env }
    const key = this.secrets.get(id)
    if (needSecret && !key) throw new Error('此配置的加密密钥尚未连接，请重新打开 Kona 设置。')
    if (profile.agentId === 'codex' || profile.agentId === 'pi') env.KONA_MODEL_KEY = key ?? ''
    if (profile.agentId === 'claude') Object.assign(env, { ANTHROPIC_BASE_URL: profile.endpoint, ANTHROPIC_API_KEY: key ?? '', ANTHROPIC_AUTH_TOKEN: '', CLAUDE_CODE_OAUTH_TOKEN: '' })
    if (profile.agentId === 'dsh') Object.assign(env, { DEEPSEEK_BASE_URL: profile.endpoint, DEEPSEEK_API_KEY: key ?? '' })
    return env
  }
  model(id: string) { if (!id) return ''; const profile = this.get(id); return profile.kind === 'api' ? profile.agentId === 'pi' ? `kona/${profile.model}` : profile.model : '' }
  close() { this.secrets.clear() }
}
