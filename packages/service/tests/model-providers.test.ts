import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { Store } from '@kona/service/store'
import { ModelProviders } from '@kona/service/model-providers'
import { AgentProfiles, dshModelId, workbuddyModelId, zcodeModelId } from '@kona/service/agent-profiles'
import { AgentAccounts } from '@kona/service/agent-accounts'
import { usageRoots } from '@kona/service/usage-collector'
import {
  providerProfileId,
  validateCustomEnvRows,
  validateProviderBaseUrl,
  validateProviderWebsiteUrl,
} from '@kona/shared/model-providers'

function withTempStore(fn: (ctx: { home: string; store: Store; providers: ModelProviders; profiles: AgentProfiles }) => Promise<void> | void) {
  return async () => {
    const home = mkdtempSync(join(tmpdir(), 'kona-model-providers-'))
    const store = new Store(home)
    const providers = new ModelProviders(store)
    const profiles = new AgentProfiles(store, providers)
    try {
      await fn({ home, store, providers, profiles })
    } finally {
      profiles.close()
      providers.close()
      store.close()
      rmSync(home, { recursive: true, force: true })
    }
  }
}

test('ModelProviders CRUD, validation, secret masking, and editing', withTempStore(async ({ providers }) => {
  const id = randomUUID()
  const now = Date.now()
  const saved = await providers.save({
    id,
    name: 'DeepSeek',
    presetId: 'deepseek',
    protocol: 'anthropic-messages',
    baseUrl: 'https://api.deepseek.com/anthropic/',
    enabled: true,
    defaultModel: 'deepseek-chat',
    models: [
      { id: 'deepseek-chat', name: 'DeepSeek Chat', enabled: true },
      { id: 'deepseek-reasoner', name: 'DeepSeek Reasoner', enabled: true, reasoning: true },
    ],
    createdAt: now,
    updatedAt: now,
  })

  assert.equal(saved.baseUrl, 'https://api.deepseek.com/anthropic')
  assert.equal(saved.hasApiKey, false)
  assert.equal(saved.models.length, 2)

  providers.setSecrets({ [id]: 'sk-test-secret' })
  assert.equal(providers.get(id).hasApiKey, true)
  assert.equal('apiKey' in providers.get(id), false)

  // Edit preserves createdAt and updates fields
  const edited = await providers.save({
    id,
    name: 'DeepSeek Pro',
    protocol: 'anthropic-messages',
    baseUrl: 'https://api.deepseek.com/anthropic',
    enabled: true,
    defaultModel: 'deepseek-reasoner',
    models: [
      { id: 'deepseek-chat', name: 'DeepSeek Chat', enabled: false },
      { id: 'deepseek-reasoner', name: 'DeepSeek Reasoner', enabled: true, reasoning: true },
    ],
    createdAt: now + 9999,
    updatedAt: now + 5000,
  })
  assert.equal(edited.createdAt, now)
  assert.equal(edited.name, 'DeepSeek Pro')
  assert.equal(edited.defaultModel, 'deepseek-reasoner')

  // Rejects non-localhost plain HTTP and credentials in URL
  await assert.rejects(() => providers.save({
    id: randomUUID(),
    name: 'Bad',
    protocol: 'openai-responses',
    baseUrl: 'http://example.com/v1',
    enabled: true,
    defaultModel: 'gpt-5',
    models: [{ id: 'gpt-5', name: 'gpt-5', enabled: true }],
    createdAt: now,
    updatedAt: now,
  }))
}))

test('AgentProfiles resolves provider:<id>:<agentId> with isolated homes, multi-model pi, codex config, and localhost Ollama without key', withTempStore(async ({ home, store, providers, profiles }) => {
  const now = Date.now()
  const codexProviderId = randomUUID()
  const piProviderId = randomUUID()
  const claudeProviderId = randomUUID()

  await providers.save({
    id: codexProviderId,
    name: 'Custom OpenAI',
    protocol: 'openai-responses',
    baseUrl: 'https://relay.example.com/v1',
    enabled: true,
    defaultModel: 'gpt-5.4',
    models: [
      { id: 'gpt-5.4', name: 'GPT-5.4', enabled: true, reasoning: true, contextWindow: 256000 },
      { id: 'gpt-5.4-mini', name: 'GPT-5.4 Mini', enabled: true, contextWindow: 131072 },
    ],
    createdAt: now,
    updatedAt: now,
  })
  await providers.save({
    id: piProviderId,
    name: 'Ollama Local',
    protocol: 'openai-completions',
    baseUrl: 'http://127.0.0.1:11434/v1',
    enabled: true,
    defaultModel: 'qwen3:32b',
    models: [
      { id: 'qwen3:32b', name: 'Qwen 3 32B', enabled: true, reasoning: true, contextWindow: 65536, maxTokens: 8192 },
      { id: 'llama3:8b', name: 'Llama 3 8B', enabled: false },
    ],
    createdAt: now,
    updatedAt: now,
  })
  await providers.save({
    id: claudeProviderId,
    name: 'Anthropic Relay',
    protocol: 'anthropic-messages',
    baseUrl: 'https://claude.example.com',
    enabled: true,
    defaultModel: 'claude-sonnet-4-6',
    models: [{ id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6', enabled: true }],
    createdAt: now,
    updatedAt: now,
  })

  providers.setSecrets({
    [codexProviderId]: 'sk-codex-123',
    [claudeProviderId]: 'sk-claude-456',
  })

  // Protocol mismatch is rejected
  assert.throws(() => profiles.select('claude', providerProfileId(codexProviderId, 'claude')))

  // Codex selection & config.toml generation
  const codexPid = providerProfileId(codexProviderId, 'codex')
  profiles.select('codex', codexPid)
  const codexEnv = await profiles.environment(codexPid, true)
  assert.equal(codexEnv.KONA_MODEL_KEY, 'sk-codex-123')
  assert.equal(codexEnv.CODEX_HOME, join(home, 'accounts', `provider-${codexProviderId}-codex`))
  const toml = await readFile(join(codexEnv.CODEX_HOME!, 'config.toml'), 'utf8')
  assert.match(toml, /base_url = "https:\/\/relay\.example\.com\/v1"/)
  assert.match(toml, /wire_api = "responses"/)
  assert.equal(profiles.providerModels(codexPid, 'codex')?.length, 2)
  assert.equal(profiles.codexContextWindow(codexPid, ''), '256000')
  assert.equal(profiles.codexContextWindow(codexPid, 'gpt-5.4-mini'), '131072')
  assert.equal(profiles.codexContextWindow(codexPid, 'unknown'), undefined)
  assert.equal(profiles.codexContextWindow('', 'gpt-5.4'), undefined)

  // Editing codex provider updates config.toml cleanly on next environment()
  await providers.save({
    id: codexProviderId,
    name: 'Custom OpenAI v2',
    protocol: 'openai-responses',
    baseUrl: 'https://relay2.example.com/v1',
    enabled: true,
    defaultModel: 'gpt-5.4-mini',
    models: [{ id: 'gpt-5.4-mini', name: 'GPT-5.4 Mini', enabled: true }],
    createdAt: now,
    updatedAt: now + 1,
  })
  const codexEnv2 = await profiles.environment(codexPid, true)
  assert.equal(profiles.codexContextWindow(codexPid, 'gpt-5.4-mini'), undefined)
  const toml2 = await readFile(join(codexEnv2.CODEX_HOME!, 'config.toml'), 'utf8')
  assert.match(toml2, /base_url = "https:\/\/relay2\.example\.com\/v1"/)
  assert.match(toml2, /model = "gpt-5\.4-mini"/)

  // Pi local Ollama without API key works and writes multi-model models.json
  const piPid = providerProfileId(piProviderId, 'pi')
  profiles.select('pi', piPid)
  const piEnv = await profiles.environment(piPid, true)
  assert.equal(piEnv.KONA_MODEL_KEY, 'local')
  const piModelsJson = JSON.parse(await readFile(join(piEnv.PI_CODING_AGENT_DIR!, 'models.json'), 'utf8'))
  assert.equal(piModelsJson.providers.kona.models.length, 1)
  assert.equal(piModelsJson.providers.kona.models[0].id, 'qwen3:32b')
  assert.equal(piModelsJson.providers.kona.models[0].contextWindow, 65536)
  assert.deepEqual(profiles.providerModels(piPid, 'pi'), [{ id: 'kona/qwen3:32b', name: 'Qwen 3 32B', isDefault: true }])

  // Claude & DSH share same Anthropic provider with isolated homes
  const claudePid = providerProfileId(claudeProviderId, 'claude')
  const dshPid = providerProfileId(claudeProviderId, 'dsh')
  const claudeEnv = await profiles.environment(claudePid, true)
  const dshEnv = await profiles.environment(dshPid, true)
  assert.notEqual(claudeEnv.CLAUDE_CONFIG_DIR, dshEnv.DSH_HOME)
  assert.equal(claudeEnv.ANTHROPIC_BASE_URL, 'https://claude.example.com')
  assert.equal(claudeEnv.ANTHROPIC_API_KEY, 'sk-claude-456')
  assert.equal(dshEnv.DEEPSEEK_BASE_URL, 'https://claude.example.com')
  assert.equal(dshEnv.DEEPSEEK_API_KEY, 'sk-claude-456')

  // Store session resolves profileName & default model, locks protocol change, and prevents removing bound provider
  const project = store.addProject(home)
  profiles.select('claude', claudePid)
  const session = store.createSession(project.id, 'claude')
  assert.equal(session.profileId, claudePid)
  assert.equal(session.profileName, 'Anthropic Relay')
  assert.equal(session.model, 'claude-sonnet-4-6')
  assert.equal(providers.get(claudeProviderId).boundSessionCount, 1)
  assert.throws(() => providers.remove(claudeProviderId), /历史会话/)
  await assert.rejects(() => providers.save({
    id: claudeProviderId,
    name: 'Anthropic Relay',
    protocol: 'openai-responses',
    baseUrl: 'https://claude.example.com',
    enabled: true,
    defaultModel: 'gpt-5',
    models: [{ id: 'gpt-5', name: 'gpt-5', enabled: true }],
    createdAt: now,
    updatedAt: now + 2,
  }), /无法修改接口协议/)

  // Usage roots include provider isolated homes
  const roots = usageRoots(home, profiles.allForUsage())
  assert.ok(roots.some(r => r.profileId === claudePid && r.path.includes(`provider-${claudeProviderId}-claude`)))
}))

test('ModelProviders fetchModels and testConnection against real local HTTP server', withTempStore(async ({ providers }) => {
  let receivedAuth = ''
  let receivedAnthropicKey = ''
  const server = createServer((req, res) => {
    receivedAuth = String(req.headers.authorization ?? '')
    receivedAnthropicKey = String(req.headers['x-api-key'] ?? '')
    if (req.url === '/v1/models') {
      if (receivedAuth === 'Bearer sk-bad') {
        res.writeHead(401, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: 'invalid key' }))
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({
        data: [
          { id: 'model-a', display_name: 'Model A' },
          { id: 'model-b' },
        ],
      }))
      return
    }
    res.writeHead(404)
    res.end()
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as { port: number }).port

  try {
    const now = Date.now()
    const openaiId = randomUUID()
    await providers.save({
      id: openaiId,
      name: 'Local OpenAI',
      protocol: 'openai-completions',
      baseUrl: `http://127.0.0.1:${port}/v1`,
      enabled: true,
      defaultModel: 'model-a',
      models: [{ id: 'model-a', name: 'Model A', enabled: true }],
      createdAt: now,
      updatedAt: now,
    })
    providers.setSecrets({ [openaiId]: 'sk-ok' })

    const fetched = await providers.fetchModels(openaiId)
    assert.equal(receivedAuth, 'Bearer sk-ok')
    assert.deepEqual(fetched.models, [
      { id: 'model-a', name: 'Model A' },
      { id: 'model-b', name: 'model-b' },
    ])

    const okTest = await providers.testConnection(openaiId)
    assert.equal(okTest.ok, true)
    assert.equal(okTest.modelCount, 2)

    // Auth failure
    providers.setSecrets({ [openaiId]: 'sk-bad' })
    const badTest = await providers.testConnection(openaiId)
    assert.equal(badTest.ok, false)
    assert.equal(badTest.status, 401)
    await assert.rejects(() => providers.fetchModels(openaiId), /认证失败/)

    // Anthropic header check
    const anthropicId = randomUUID()
    await providers.save({
      id: anthropicId,
      name: 'Local Anthropic',
      protocol: 'anthropic-messages',
      baseUrl: `http://127.0.0.1:${port}`,
      enabled: true,
      defaultModel: 'model-a',
      models: [{ id: 'model-a', name: 'Model A', enabled: true }],
      createdAt: now,
      updatedAt: now,
    })
    providers.setSecrets({ [anthropicId]: 'sk-ant-ok' })
    const antRes = await providers.testConnection(anthropicId)
    assert.equal(antRes.ok, true)
    assert.equal(receivedAnthropicKey, 'sk-ant-ok')
    assert.equal(receivedAuth, '')
    await providers.fetchModels(anthropicId)
    assert.equal(receivedAnthropicKey, 'sk-ant-ok')
    assert.equal(receivedAuth, '')

    // Draft probe works without saving provider first
    const draftFetch = await providers.fetchModelsDirect({
      protocol: 'openai-completions',
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: 'sk-draft-key',
    })
    assert.equal(receivedAuth, 'Bearer sk-draft-key')
    assert.equal(draftFetch.models.length, 2)
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
}))

test('Legacy providers use API keys and retain Claude model mapping, custom env and target agents', withTempStore(async ({ store, providers, profiles }) => {
  const now = Date.now()
  const id = randomUUID()
  store.setSetting('model-providers', JSON.stringify([{
    id,
    name: 'DeepSeek Custom',
    protocol: 'anthropic-messages',
    baseUrl: 'https://api.deepseek.com/anthropic',
    authMode: 'auth-token',
    enabled: true,
    targetAgents: ['claude'],
    defaultModel: 'deepseek-chat',
    models: [
      { id: 'deepseek-chat', name: 'DeepSeek Chat', enabled: true },
      { id: 'deepseek-reasoner', name: 'DeepSeek Reasoner', enabled: true, reasoning: true },
    ],
    modelMapping: {
      haiku: 'deepseek-chat',
      sonnet: 'deepseek-chat',
      opus: 'deepseek-reasoner',
      smallFast: 'deepseek-chat',
    },
    customEnv: {
      API_TIMEOUT_MS: '300000',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    },
    websiteUrl: 'https://platform.deepseek.com',
    notes: '主力中转配置',
    createdAt: now,
    updatedAt: now,
  }]))
  providers.setSecrets({ [id]: 'sk-ds-key' })
  assert.equal('authMode' in providers.get(id), false)

  // Target agent filtering: claude allowed, dsh excluded
  assert.equal(providers.forAgent('claude').length, 1)
  assert.equal(providers.forAgent('dsh').length, 0)
  assert.throws(() => profiles.select('dsh', providerProfileId(id, 'dsh')), /未分配/)

  // Claude uses the existing key even when the stored mode was auth-token.
  const claudePid = providerProfileId(id, 'claude')
  profiles.select('claude', claudePid)
  const env = await profiles.environment(claudePid, true)
  assert.equal(env.ANTHROPIC_AUTH_TOKEN, '')
  assert.equal(env.ANTHROPIC_API_KEY, 'sk-ds-key')
  assert.equal(env.ANTHROPIC_MODEL, undefined)
  assert.equal(env.ANTHROPIC_DEFAULT_HAIKU_MODEL, 'deepseek-chat')
  assert.equal(env.ANTHROPIC_DEFAULT_SONNET_MODEL, 'deepseek-chat')
  assert.equal(env.ANTHROPIC_DEFAULT_OPUS_MODEL, 'deepseek-reasoner')
  assert.equal(env.ANTHROPIC_SMALL_FAST_MODEL, 'deepseek-chat')
  assert.equal(env.API_TIMEOUT_MS, '300000')
  assert.equal(env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC, '1')

  providers.toggle(id, false)
  assert.equal('authMode' in JSON.parse(store.setting('model-providers')!)[0], false)

  // Rejects dangerous custom env keys
  await assert.rejects(() => providers.save({
    id: randomUUID(),
    name: 'Unsafe Env',
    protocol: 'anthropic-messages',
    baseUrl: 'https://api.example.com',
    enabled: true,
    defaultModel: 'm1',
    models: [{ id: 'm1', name: 'm1', enabled: true }],
    customEnv: { PATH: '/tmp/evil' },
    createdAt: now,
    updatedAt: now,
  }), /受保护/)

  // Rejects saving without any enabled model or without any target agent
  await assert.rejects(() => providers.save({
    id: randomUUID(),
    name: 'No Enabled Model',
    protocol: 'anthropic-messages',
    baseUrl: 'https://api.example.com',
    enabled: true,
    targetAgents: ['claude'],
    defaultModel: 'm1',
    models: [{ id: 'm1', name: 'm1', enabled: false }],
    createdAt: now,
    updatedAt: now,
  }), /至少启用一个模型/)

  await assert.rejects(() => providers.save({
    id: randomUUID(),
    name: 'No Target Agent',
    protocol: 'anthropic-messages',
    baseUrl: 'https://api.example.com',
    enabled: true,
    targetAgents: [],
    defaultModel: 'm1',
    models: [{ id: 'm1', name: 'm1', enabled: true }],
    createdAt: now,
    updatedAt: now,
  }), /至少选择一个适用 Agent/)

  // Shared form validators match backend rules
  assert.ok(validateProviderBaseUrl(''))
  assert.ok(validateProviderBaseUrl('not-a-url'))
  assert.ok(validateProviderBaseUrl('http://example.com/v1'))
  assert.equal(validateProviderBaseUrl('http://127.0.0.1:11434/v1'), null)
  assert.equal(validateProviderBaseUrl('https://api.example.com/v1'), null)
  assert.equal(validateProviderWebsiteUrl(''), null)
  assert.ok(validateProviderWebsiteUrl('ftp://example.com'))
  assert.ok(validateCustomEnvRows([{ key: '', value: '1' }]))
  assert.ok(validateCustomEnvRows([{ key: 'PATH', value: '/tmp' }]))
  assert.ok(validateCustomEnvRows([{ key: 'FOO', value: '1' }, { key: 'FOO', value: '2' }]))
  assert.equal(validateCustomEnvRows([{ key: 'API_TIMEOUT_MS', value: '300000' }]), null)
}))

test('DSH supports all three protocols via provider-patch.yaml and WorkBuddy supports openai-completions via models.json', withTempStore(async ({ home, providers, profiles }) => {
  const now = Date.now()
  const anthId = randomUUID()
  const respId = randomUUID()
  const chatId = randomUUID()

  await providers.save({
    id: anthId,
    name: 'Anthropic Relay',
    protocol: 'anthropic-messages',
    baseUrl: 'https://anth.example.com/v1',
    enabled: true,
    targetAgents: ['claude', 'dsh', 'zcode'],
    defaultModel: 'claude-sonnet-4-6',
    models: [{ id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6', enabled: true }],
    createdAt: now,
    updatedAt: now,
  })
  await providers.save({
    id: respId,
    name: 'Responses Relay',
    protocol: 'openai-responses',
    baseUrl: 'https://resp.example.com/v1',
    enabled: true,
    targetAgents: ['codex', 'dsh', 'zcode'],
    defaultModel: 'gpt-5.4',
    models: [{ id: 'gpt-5.4', name: 'GPT 5.4', enabled: true }],
    createdAt: now,
    updatedAt: now,
  })
  await providers.save({
    id: chatId,
    name: 'Chat Relay',
    protocol: 'openai-completions',
    baseUrl: 'https://chat.example.com/v1',
    enabled: true,
    targetAgents: ['pi', 'dsh', 'zcode', 'workbuddy', 'workbuddy-ai'],
    defaultModel: 'deepseek-v3',
    models: [
      { id: 'deepseek-v3', name: 'DeepSeek V3', enabled: true, reasoning: true, contextWindow: 131072, maxTokens: 16384 },
      { id: 'disabled-model', name: 'Disabled', enabled: false },
    ],
    createdAt: now,
    updatedAt: now,
  })
  providers.setSecrets({
    [anthId]: 'sk-anth-secret',
    [respId]: 'sk-resp-secret',
    [chatId]: 'sk-chat-secret',
  })

  // DSH anthropic strips trailing /v1 so llm-pi-ai posts to /v1/messages
  const dshAnthPid = providerProfileId(anthId, 'dsh')
  profiles.select('dsh', dshAnthPid)
  const dshAnthEnv = await profiles.environment(dshAnthPid, true)
  assert.equal(dshAnthEnv.KONA_MODEL_KEY, 'sk-anth-secret')
  assert.ok(dshAnthEnv.KONA_DSH_PATCH?.endsWith('provider-patch.yaml'))
  const dshAnthPatch = JSON.parse(await readFile(dshAnthEnv.KONA_DSH_PATCH!, 'utf8'))
  assert.equal(dshAnthPatch[0].config.providers[`kona-${anthId}`].api, 'anthropic-messages')
  assert.equal(dshAnthPatch[0].config.providers[`kona-${anthId}`].baseURL, 'https://anth.example.com')
  assert.equal(dshAnthPatch[0].config.providers[`kona-${anthId}`].apiKeyEnv, 'KONA_MODEL_KEY')
  assert.equal(profiles.model(dshAnthPid), dshModelId(anthId, 'claude-sonnet-4-6'))

  // DSH openai-responses
  const dshRespPid = providerProfileId(respId, 'dsh')
  profiles.select('dsh', dshRespPid)
  const dshRespEnv = await profiles.environment(dshRespPid, true)
  const dshRespPatch = JSON.parse(await readFile(dshRespEnv.KONA_DSH_PATCH!, 'utf8'))
  assert.equal(dshRespPatch[0].config.providers[`kona-${respId}`].api, 'openai-responses')
  assert.equal(dshRespPatch[0].config.providers[`kona-${respId}`].baseURL, 'https://resp.example.com/v1')
  assert.equal(profiles.providerModels(dshRespPid, 'dsh')?.[0]?.id, dshModelId(respId, 'gpt-5.4'))

  // DSH openai-completions
  const dshChatPid = providerProfileId(chatId, 'dsh')
  profiles.select('dsh', dshChatPid)
  const dshChatEnv = await profiles.environment(dshChatPid, true)
  const dshChatPatch = JSON.parse(await readFile(dshChatEnv.KONA_DSH_PATCH!, 'utf8'))
  assert.equal(dshChatPatch[0].config.providers[`kona-${chatId}`].api, 'openai-completions')
  assert.equal(dshChatPatch[0].config.providers[`kona-${chatId}`].models.length, 1)

  // WorkBuddy openai-completions
  const wbPid = providerProfileId(chatId, 'workbuddy')
  profiles.select('workbuddy', wbPid)
  const wbEnv = await profiles.environment(wbPid, true)
  assert.equal(wbEnv.KONA_MODEL_KEY, 'sk-chat-secret')
  assert.equal(wbEnv.CODEBUDDY_DISABLE_BUILTIN_MODELS, '1')
  assert.equal(wbEnv.CODEBUDDY_AUTH_TOKEN, '')
  assert.equal(wbEnv.WORKBUDDY_CONFIG_DIR, wbEnv.CODEBUDDY_CONFIG_DIR)
  const wbModelsRaw = await readFile(join(wbEnv.WORKBUDDY_CONFIG_DIR!, 'models.json'), 'utf8')
  assert.equal(wbModelsRaw.includes('sk-chat-secret'), false)
  const wbModels = JSON.parse(wbModelsRaw)
  assert.equal(wbModels.models.length, 1)
  assert.equal(wbModels.models[0].url, 'https://chat.example.com/v1/chat/completions')
  assert.equal(wbModels.models[0].apiKey, '${KONA_MODEL_KEY}')
  assert.equal(profiles.model(wbPid), workbuddyModelId('deepseek-v3'))
  assert.equal(profiles.providerModels(wbPid, 'workbuddy')?.[0]?.id, 'custom-local:deepseek-v3')

  // AgentAccounts.launch allows WorkBuddy custom provider without WorkBuddy OAuth login
  const accounts = new AgentAccounts(home, profiles, {
    agents: () => [],
    assertIdle: () => {},
    assertWorkbuddyIdle: () => {},
    releaseDrivers: async () => {},
    changed: () => {},
  })
  try {
    const launch = await accounts.launch({
      agentId: 'workbuddy',
      profileId: wbPid,
      command: '/usr/bin/true',
      cwd: home,
    })
    assert.equal(launch.model, 'custom-local:deepseek-v3')
    assert.equal(launch.env?.CODEBUDDY_DISABLE_BUILTIN_MODELS, '1')
    assert.equal(launch.env?.KONA_MODEL_KEY, 'sk-chat-secret')

    // ZCode supports anthropic-messages, openai-responses, and openai-completions via ZCODE_PERSONAL_PROVIDER_CONFIG_FILE
    const zcChatPid = providerProfileId(chatId, 'zcode')
    profiles.select('zcode', zcChatPid)
    const zcLaunch = await accounts.launch({
      agentId: 'zcode',
      profileId: zcChatPid,
      command: '/usr/bin/true',
      cwd: home,
    })
    assert.equal(zcLaunch.model, zcodeModelId(chatId, 'deepseek-v3'))
    assert.ok(zcLaunch.env?.ZCODE_PERSONAL_PROVIDER_CONFIG_FILE?.endsWith('provider_config.json'))
    const zcCfg = JSON.parse(await readFile(zcLaunch.env!.ZCODE_PERSONAL_PROVIDER_CONFIG_FILE!, 'utf8'))
    assert.equal(zcCfg.config.providerConfigRules.providerRules[0].providerId, `kona-${chatId}`)
    assert.equal(zcCfg.config.providerConfigRules.providerRules[0].config.group, 'standard-personal')
    assert.equal(zcCfg.config.providerConfigRules.providerRules[0].config.api.type, 'openai-chat-completions')
    assert.equal(zcCfg.config.providerConfigRules.providerRules[0].config.access.apiKey, 'sk-chat-secret')
    assert.deepEqual(zcCfg.config.providerConfigRules.providerRules[0].config.personalModelIds, ['deepseek-v3'])
    assert.equal(profiles.providerModels(zcChatPid, 'zcode')?.[0]?.id, zcodeModelId(chatId, 'deepseek-v3'))

    const zcAnthPid = providerProfileId(anthId, 'zcode')
    const zcAnthEnv = await profiles.environment(zcAnthPid, true)
    const zcAnthCfg = JSON.parse(await readFile(zcAnthEnv.ZCODE_PERSONAL_PROVIDER_CONFIG_FILE!, 'utf8'))
    assert.equal(zcAnthCfg.config.providerConfigRules.providerRules[0].config.api.type, 'anthropic-messages')

    const zcRespPid = providerProfileId(respId, 'zcode')
    const zcRespEnv = await profiles.environment(zcRespPid, true)
    const zcRespCfg = JSON.parse(await readFile(zcRespEnv.ZCODE_PERSONAL_PROVIDER_CONFIG_FILE!, 'utf8'))
    assert.equal(zcRespCfg.config.providerConfigRules.providerRules[0].config.api.type, 'openai-responses')
  } finally {
    await accounts.close()
  }
}))
