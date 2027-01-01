import { t } from '@kona/shared/i18n'
import { mkdir, writeFile, readFile, realpath, lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { AgentModel } from '@kona/shared/agent-models'
import type { AgentId } from '@kona/shared/protocol'
import type { AgentProfile } from '@kona/shared/agent-profiles'
import { agentSupportsProvider, compatibleAgentsForProtocol, isLocalProviderEndpoint, parseProviderProfileId, providerAppliesToAgent, providerProfileId, type ModelProviderProtocol } from '@kona/shared/model-providers'
import { isWorkbuddyAgent } from '@kona/shared/workbuddy-runtime'
import type { ModelProviders } from './model-providers'
import type { Store } from './store'

export const WORKBUDDY_CUSTOM_MODEL_PREFIX = 'custom-local:'
const WORKBUDDY_PROVIDER_PLACEHOLDER_KEY = 'kona-model-provider'

export function dshProviderKey(providerId?: string): string {
  return providerId ? `kona-${providerId}` : 'kona'
}

export function dshModelId(providerId: string | undefined, modelId: string): string {
  return JSON.stringify([dshProviderKey(providerId), modelId])
}

export function zcodeProviderKey(providerId?: string): string {
  return providerId ? `kona-${providerId}` : 'kona'
}

export function zcodeModelId(providerId: string | undefined, modelId: string): string {
  const prefix = `${zcodeProviderKey(providerId)}/`
  return modelId.startsWith(prefix) ? modelId : `${prefix}${modelId}`
}

function zcodeApiType(protocol: ModelProviderProtocol): 'anthropic-messages' | 'openai-responses' | 'openai-chat-completions' {
  if (protocol === 'anthropic-messages') return 'anthropic-messages'
  if (protocol === 'openai-responses') return 'openai-responses'
  return 'openai-chat-completions'
}

export function workbuddyModelId(modelId: string): string {
  return modelId.startsWith(WORKBUDDY_CUSTOM_MODEL_PREFIX) ? modelId : `${WORKBUDDY_CUSTOM_MODEL_PREFIX}${modelId}`
}

function normalizeDshBaseUrl(endpoint: string, protocol: ModelProviderProtocol): string {
  const trimmed = endpoint.trim().replace(/\/+$/, '')
  if (protocol === 'anthropic-messages') {
    return trimmed.replace(/\/v1$/i, '')
  }
  return trimmed
}

function workbuddyChatUrl(endpoint: string): string {
  const trimmed = endpoint.trim().replace(/\/+$/, '')
  return trimmed.endsWith('/chat/completions') ? trimmed : `${trimmed}/chat/completions`
}

import { profileSchema, validateProfile } from '@kona/shared/agent-profile-schema'

export { profileSchema, validateProfile }

export class AgentProfiles {
  private secrets = new Map<string, string>()
  private adding: Promise<unknown> = Promise.resolve()
  constructor(private store: Store, private providers?: ModelProviders) {}
  list(id: AgentId) { return { profiles: this.all().filter(profile => profile.agentId === id), selectedId: this.selected(id) } }
  all(): AgentProfile[] { return JSON.parse(this.store.setting('agent-profiles') ?? '[]').map(validateProfile) }
  allForUsage(): AgentProfile[] {
    const legacy = this.all()
    if (!this.providers) return legacy
    const synthetic: AgentProfile[] = []
    for (const provider of this.providers.list()) {
      const model = provider.defaultModel || provider.models.find(m => m.enabled)?.id || provider.models[0]?.id || ''
      for (const agent of compatibleAgentsForProtocol(provider.protocol)) {
        synthetic.push({
          id: providerProfileId(provider.id, agent),
          agentId: agent,
          name: provider.name,
          kind: 'api',
          endpoint: provider.baseUrl,
          model,
          createdAt: provider.createdAt,
        })
      }
    }
    return [...legacy, ...synthetic]
  }
  selected(id: AgentId) { return this.store.setting(`agent.${id}.profile`) ?? '' }
  private resolveProviderProfile(id: string): AgentProfile | null {
    const parsed = parseProviderProfileId(id)
    if (!parsed || !this.providers) return null
    const provider = this.providers.find(parsed.providerId)
    if (!provider || !agentSupportsProvider(parsed.agentId, provider.protocol)) return null
    const model = provider.defaultModel || provider.models.find(m => m.enabled)?.id || provider.models[0]?.id || ''
    return {
      id,
      agentId: parsed.agentId,
      name: provider.name,
      kind: 'api',
      endpoint: provider.baseUrl,
      model,
      createdAt: provider.createdAt,
    }
  }
  get(id: string): AgentProfile {
    const providerProfile = this.resolveProviderProfile(id)
    if (providerProfile) return providerProfile
    const profile = this.all().find(profile => profile.id === id)
    if (!profile) throw new Error(t('账号配置不存在。'))
    return profile
  }
  add(input: unknown): Promise<AgentProfile> {
    const job = this.adding.then(() => this.addOne(input))
    this.adding = job.catch(() => {}); return job
  }
  private async addOne(input: unknown) {
    const profile = validateProfile(input), all = this.all()
    if (all.length >= 100 || all.some(p => p.id === profile.id)) throw new Error(t('账号配置已存在或数量达到上限。'))
    await this.prepare(profile)
    this.store.setSetting('agent-profiles', JSON.stringify([...this.all(), profile])); return profile
  }
  select(id: AgentId, profileId: string) {
    if (profileId) {
      const parsed = parseProviderProfileId(profileId)
      if (parsed) {
        if (parsed.agentId !== id) throw new Error(t('模型供应商配置与当前 Agent 不匹配。'))
        const provider = this.providers?.find(parsed.providerId)
        if (!provider || !providerAppliesToAgent(provider, id)) throw new Error(t('此模型供应商未启用或未分配给当前 Agent。'))
      } else if (this.get(profileId).agentId !== id) {
        throw new Error(t('账号不属于此 Agent。'))
      }
    }
    this.store.setSetting(`agent.${id}.profile`, profileId)
  }
  bind(sessionId: string, profileId?: string) {
    const session = this.store.session(sessionId), id = profileId ?? this.selected(session.agentId)
    if (id && this.get(id).agentId !== session.agentId) throw new Error(t('账号与会话不匹配。'))
    this.store.setSetting(`session.${sessionId}.profile`, id)
  }
  bound(sessionId: string) { return this.store.setting(`session.${sessionId}.profile`) ?? '' }
  remove(agentId: AgentId, id: string) {
    if (parseProviderProfileId(id)) throw new Error(t('请在「模型供应商」设置中管理此配置。'))
    if (this.get(id).agentId !== agentId) throw new Error(t('账号不属于此 Agent。'))
    if (this.store.sessions().some(s => this.bound(s.id) === id)) throw new Error(t('此账号仍被会话使用，请保留它以继续读取原生历史。'))
    this.store.setSetting('agent-profiles', JSON.stringify(this.all().filter(p => p.id !== id)))
    if (this.selected(agentId) === id) this.select(agentId, '')
    this.secrets.delete(id)
  }
  secret(id: string, value: string) { if (this.get(id).kind !== 'api' || !value || value.length > 32768 || /[\r\n\0]/.test(value)) throw new Error(t('模型密钥无效。')); this.secrets.set(id, value) }
  private dirName(profile: AgentProfile) {
    const parsed = parseProviderProfileId(profile.id)
    return parsed ? `provider-${parsed.providerId}-${parsed.agentId}` : profile.id
  }
  home(profile: AgentProfile) { return join(this.store.home, 'accounts', this.dirName(profile)) }
  async prepare(profile: AgentProfile) {
    const root = join(this.store.home, 'accounts'), dirName = this.dirName(profile), home = join(root, dirName)
    await mkdir(root, { recursive: true, mode: 0o700 })
    if ((await lstat(root)).isSymbolicLink()) throw new Error(t('账号目录不能是软链接。'))
    await mkdir(home, { recursive: true, mode: 0o700 })
    if ((await lstat(home)).isSymbolicLink() || await realpath(home) !== join(await realpath(root), dirName)) throw new Error(t('账号目录已变化。'))
    if (profile.kind !== 'api') return

    const parsed = parseProviderProfileId(profile.id)
    const provider = parsed && this.providers ? this.providers.find(parsed.providerId) : null
    const save = async (name: string, data: string) => {
      const path = join(home, name)
      if (parsed) {
        try {
          const stat = await lstat(path)
          if (stat.isSymbolicLink()) throw new Error(t('账号配置文件不能是软链接。'))
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        }
        await writeFile(path, data, { mode: 0o600 })
        return
      }
      try { const old = await readFile(path, 'utf8'); if (old !== data) throw new Error(t('账号配置文件发生变化，请新增配置。')) }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; await writeFile(path, data, { flag: 'wx', mode: 0o600 }) }
    }
    if (profile.agentId === 'codex') {
      await save('config.toml', `model = ${JSON.stringify(profile.model)}\nmodel_provider = "kona"\n[model_providers.kona]\nname = ${JSON.stringify(provider?.name || 'Kona configured provider')}\nbase_url = ${JSON.stringify(profile.endpoint)}\nenv_key = "KONA_MODEL_KEY"\nwire_api = "responses"\n`)
    }
    if (profile.agentId === 'pi') {
      const enabledModels = provider
        ? provider.models.filter(m => m.enabled)
        : [{ id: profile.model, name: profile.model, enabled: true }]
      const piModels = (enabledModels.length ? enabledModels : [{ id: profile.model, name: profile.model, enabled: true }]).map(m => ({
        id: m.id,
        name: m.name || m.id,
        reasoning: Boolean(m.reasoning),
        input: ['text'],
        contextWindow: m.contextWindow ?? 128000,
        maxTokens: m.maxTokens ?? 16384,
      }))
      await save('models.json', JSON.stringify({
        providers: {
          kona: {
            baseUrl: profile.endpoint,
            api: 'openai-completions',
            apiKey: '$KONA_MODEL_KEY',
            models: piModels,
          },
        },
      }))
    }
    if (profile.agentId === 'dsh') {
      const protocol: ModelProviderProtocol = provider?.protocol ?? 'anthropic-messages'
      const enabledModels = provider
        ? provider.models.filter(m => m.enabled)
        : [{ id: profile.model, name: profile.model, enabled: true }]
      const dshModels = (enabledModels.length ? enabledModels : [{ id: profile.model, name: profile.model, enabled: true }]).map(m => ({
        id: m.id,
        name: m.name || m.id,
        input: ['text'],
        contextWindow: m.contextWindow ?? 128000,
        maxTokens: m.maxTokens ?? 16384,
      }))
      const providerKey = dshProviderKey(parsed?.providerId)
      const defaultModelId = profile.model || dshModels[0]?.id || ''
      const patch = [
        {
          id: 'llm-pi-ai',
          config: {
            providers: {
              [providerKey]: {
                displayName: provider?.name || 'Kona configured provider',
                apiKeyEnv: 'KONA_MODEL_KEY',
                api: protocol,
                baseURL: normalizeDshBaseUrl(profile.endpoint, protocol),
                models: dshModels,
              },
            },
          },
        },
        ...(defaultModelId ? [{
          id: 'agent-default-model',
          config: {
            provider: providerKey,
            model: defaultModelId,
          },
        }] : []),
      ]
      await save('provider-patch.yaml', JSON.stringify(patch, null, 2))
    }
    if (isWorkbuddyAgent(profile.agentId)) {
      for (const dir of ['projects', 'blobs']) {
        await mkdir(join(home, dir), { recursive: true, mode: 0o700 })
      }
      const enabledModels = provider
        ? provider.models.filter(m => m.enabled)
        : [{ id: profile.model, name: profile.model, enabled: true }]
      const list = enabledModels.length ? enabledModels : [{ id: profile.model, name: profile.model, enabled: true }]
      const url = workbuddyChatUrl(profile.endpoint)
      const vendor = provider?.name || 'kona'
      await save('models.json', JSON.stringify({
        models: list.map(m => ({
          id: m.id,
          name: m.name || m.id,
          vendor,
          url,
          apiKey: '${KONA_MODEL_KEY}',
          maxInputTokens: m.contextWindow ?? 128000,
          maxOutputTokens: m.maxTokens ?? 8192,
          supportsToolCall: true,
          supportsImages: false,
          ...(m.reasoning ? { supportsReasoning: true } : {}),
        })),
        availableModels: list.map(m => m.id),
      }, null, 2))
    }
  }
  async environment(id: string, needSecret = false): Promise<NodeJS.ProcessEnv> {
    if (!id) return {}
    const profile = this.get(id); await this.prepare(profile); const home = this.home(profile)
    const env: NodeJS.ProcessEnv = profile.agentId === 'codex'
      ? { CODEX_HOME: home }
      : profile.agentId === 'claude'
        ? { CLAUDE_CONFIG_DIR: home }
        : profile.agentId === 'pi'
          ? { PI_CODING_AGENT_DIR: home }
          : profile.agentId === 'dsh'
            ? { DSH_HOME: home }
            : profile.agentId === 'zcode'
              ? {}
              : profile.agentId === 'workbuddy'
                ? { WORKBUDDY_CONFIG_DIR: home }
                : { WORKBUDDY_AI_CONFIG_DIR: home }
    if (profile.kind === 'native') { if (profile.agentId === 'claude') Object.assign(env, { ANTHROPIC_AUTH_TOKEN: '', ANTHROPIC_API_KEY: '', CLAUDE_CODE_OAUTH_TOKEN: '', ANTHROPIC_BASE_URL: '' }); if (profile.agentId === 'codex') Object.assign(env, { OPENAI_API_KEY: '', OPENAI_BASE_URL: '' }); return env }
    const parsed = parseProviderProfileId(id)
    const provider = parsed ? this.providers?.find(parsed.providerId) : null
    let key = parsed ? this.providers?.secret(parsed.providerId) : this.secrets.get(id)
    if (needSecret && !key) {
      if (parsed && isLocalProviderEndpoint(profile.endpoint)) key = 'local'
      else throw new Error(parsed ? t('此模型供应商尚未配置 API Key，请前往「设置 → 模型供应商」填写。') : t('此配置的加密密钥尚未连接，请重新打开 Kona 设置。'))
    }
    const result: NodeJS.ProcessEnv = { ...(provider?.customEnv ?? {}), ...env }
    if (profile.agentId === 'codex' || profile.agentId === 'pi') result.KONA_MODEL_KEY = key ?? ''
    if (profile.agentId === 'claude') {
      Object.assign(result, {
        ANTHROPIC_BASE_URL: profile.endpoint,
        CLAUDE_CODE_OAUTH_TOKEN: '',
        ANTHROPIC_API_KEY: key ?? '',
        ANTHROPIC_AUTH_TOKEN: '',
        ...(provider?.modelMapping?.haiku ? { ANTHROPIC_DEFAULT_HAIKU_MODEL: provider.modelMapping.haiku } : {}),
        ...(provider?.modelMapping?.sonnet ? { ANTHROPIC_DEFAULT_SONNET_MODEL: provider.modelMapping.sonnet } : {}),
        ...(provider?.modelMapping?.opus ? { ANTHROPIC_DEFAULT_OPUS_MODEL: provider.modelMapping.opus } : {}),
        ...(provider?.modelMapping?.smallFast ? { ANTHROPIC_SMALL_FAST_MODEL: provider.modelMapping.smallFast } : {}),
      })
    }
    if (profile.agentId === 'dsh') {
      Object.assign(result, {
        DEEPSEEK_BASE_URL: profile.endpoint,
        DEEPSEEK_API_KEY: key ?? '',
        KONA_MODEL_KEY: key ?? '',
        KONA_DSH_PATCH: join(home, 'provider-patch.yaml'),
      })
    }
    if (profile.agentId === 'zcode') {
      const protocol: ModelProviderProtocol = provider?.protocol ?? 'anthropic-messages'
      const enabledModels = provider
        ? provider.models.filter(m => m.enabled)
        : [{ id: profile.model, name: profile.model, enabled: true }]
      const list = enabledModels.length ? enabledModels : [{ id: profile.model, name: profile.model, enabled: true }]
      const defaultId = profile.model || list[0]?.id || ''
      const orderedIds = [...new Set([
        ...(defaultId ? [defaultId] : []),
        ...list.map(m => m.id).filter(Boolean),
      ])]
      const configPath = join(home, 'provider_config.json')
      try {
        const stat = await lstat(configPath)
        if (stat.isSymbolicLink()) throw new Error(t('账号配置文件不能是软链接。'))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
      await writeFile(configPath, JSON.stringify({
        schemaVersion: 1,
        config: {
          providerConfigRules: {
            providerRules: [{
              providerId: zcodeProviderKey(parsed?.providerId),
              providerName: provider?.name || 'Kona configured provider',
              enabled: true,
              config: {
                group: 'standard-personal',
                access: { type: 'api-key', apiKey: key || WORKBUDDY_PROVIDER_PLACEHOLDER_KEY },
                api: {
                  type: zcodeApiType(protocol),
                  baseUrl: profile.endpoint.trim().replace(/\/+$/, ''),
                },
                personalModelIds: orderedIds,
                modelOrder: orderedIds,
              },
            }],
          },
          modelConfigRules: { providerModelRules: [], manualProviderModelRules: [] },
        },
      }, null, 2), { mode: 0o600 })
      Object.assign(result, {
        ZCODE_PERSONAL_PROVIDER_CONFIG_FILE: configPath,
      })
    }
    if (isWorkbuddyAgent(profile.agentId)) {
      for (const envKey of Object.keys(process.env)) {
        if (envKey.startsWith('CODEBUDDY_')) result[envKey] = ''
      }
      for (const envKey of ['ACC_PRODUCT_CONFIG_V2', 'ACC_PRODUCT_CONFIG_V3', 'ACC_PRODUCT_CONFIG_PATH', 'ACC_USER_ID', 'ACC_USER_NICKNAME']) {
        result[envKey] = ''
      }
      Object.assign(result, {
        WORKBUDDY_CONFIG_DIR: home,
        CODEBUDDY_CONFIG_DIR: home,
        CODEBUDDY_API_KEY: WORKBUDDY_PROVIDER_PLACEHOLDER_KEY,
        CODEBUDDY_AUTH_TOKEN: '',
        CODEBUDDY_API_KEY_HELPER_DISABLED: '1',
        CODEBUDDY_BASE_URL: '',
        CODEBUDDY_DISABLE_BUILTIN_MODELS: '1',
        CODEBUDDY_DISABLE_CUSTOM_MODELS_FILE: '',
        KONA_MODEL_KEY: key ?? '',
      })
    }
    return result
  }
  model(id: string) {
    if (!id) return ''
    const profile = this.get(id)
    if (profile.kind !== 'api') return ''
    const parsed = parseProviderProfileId(id)
    if (profile.agentId === 'pi') return `kona/${profile.model}`
    if (profile.agentId === 'dsh') return dshModelId(parsed?.providerId, profile.model)
    if (profile.agentId === 'zcode') return zcodeModelId(parsed?.providerId, profile.model)
    if (isWorkbuddyAgent(profile.agentId)) return workbuddyModelId(profile.model)
    return profile.model
  }
  codexContextWindow(profileId: string, model: string): string | undefined {
    const parsed = parseProviderProfileId(profileId)
    if (parsed?.agentId !== 'codex') return undefined
    const provider = this.providers?.find(parsed.providerId)
    if (provider?.protocol !== 'openai-responses') return undefined
    const target = model || provider.defaultModel
    return provider.models.find(item => item.enabled && item.id === target)?.contextWindow?.toString()
  }
  providerModels(profileId: string, agentId: AgentId): AgentModel[] | null {
    const parsed = parseProviderProfileId(profileId)
    if (!parsed || parsed.agentId !== agentId || !this.providers) return null
    const provider = this.providers.find(parsed.providerId)
    if (!provider || !agentSupportsProvider(agentId, provider.protocol)) return null
    const enabled = provider.models.filter(m => m.enabled)
    const list = enabled.length ? enabled : (provider.defaultModel ? [{ id: provider.defaultModel, name: provider.defaultModel, enabled: true }] : [])
    const defaultId = provider.defaultModel || list[0]?.id || ''
    return list.map(m => ({
      id: agentId === 'pi'
        ? `kona/${m.id}`
        : agentId === 'dsh'
          ? dshModelId(parsed.providerId, m.id)
          : agentId === 'zcode'
            ? zcodeModelId(parsed.providerId, m.id)
            : isWorkbuddyAgent(agentId)
              ? workbuddyModelId(m.id)
              : m.id,
      name: m.name || m.id,
      ...(m.id === defaultId ? { isDefault: true as const } : {}),
      ...(agentId === 'codex' && m.reasoning ? { reasoning: { levels: ['low', 'medium', 'high'], defaultLevel: 'medium' } } : {}),
    }))
  }
  close() { this.secrets.clear() }
}
