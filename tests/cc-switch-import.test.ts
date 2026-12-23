import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import {
  buildCcSwitchPreview,
  parseCodexToml,
  readCcSwitchProviders,
} from '@kona/desktop/main/cc-switch-import'
import { validateStoredModelProvider } from '@kona/service/model-providers'
import type { ModelProvider } from '@kona/shared/model-providers'

test('parseCodexToml extracts model, provider section base_url and ignores unrelated sections', () => {
  const toml = `
approvals_reviewer = "user"
model = "gpt-6.1-sol" # comment
model_provider = "custom"

[projects."/Users/demo/project"]
trust_level = "trusted"

[mcp_servers.demo]
url = "https://wrong.example.com/mcp"

[model_providers]

[model_providers.custom]
name = "custom"
wire_api = "responses"
env_key = "CUSTOM_KEY"
base_url = "https://relay.example.com/v1" # trailing comment
`
  const parsed = parseCodexToml(toml)
  assert.equal(parsed.model, 'gpt-6.1-sol')
  assert.equal(parsed.modelProvider, 'custom')
  assert.equal(parsed.baseUrl, 'https://relay.example.com/v1')
  assert.equal(parsed.wireApi, 'responses')
  assert.equal(parsed.envKey, 'CUSTOM_KEY')
})

test('readCcSwitchProviders parses sqlite providers across claude, codex, dsh and strips secrets from preview', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kona-cc-switch-test-'))
  const dbPath = join(dir, 'cc-switch.db')
  try {
    const db = new DatabaseSync(dbPath)
    db.exec(`
      CREATE TABLE providers (
        id TEXT NOT NULL,
        app_type TEXT NOT NULL,
        name TEXT NOT NULL,
        settings_config TEXT NOT NULL,
        website_url TEXT,
        category TEXT,
        created_at INTEGER,
        sort_index INTEGER,
        notes TEXT,
        is_current BOOLEAN NOT NULL DEFAULT 0,
        PRIMARY KEY (id, app_type)
      )
    `)
    const insert = db.prepare(
      'INSERT INTO providers (id, app_type, name, settings_config, website_url, category, created_at, sort_index, notes, is_current) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )

    // 1. Claude with explicit models, slot mapping, allowed + blocked env vars
    insert.run('c1', 'claude', 'Hyper API', JSON.stringify({
      model: 'claude-opus-4-6',
      env: {
        ANTHROPIC_BASE_URL: 'https://hyper.example.com',
        ANTHROPIC_AUTH_TOKEN: 'sk-claude-secret-1',
        ANTHROPIC_DEFAULT_SONNET_MODEL: 'claude-sonnet-4-6',
        ANTHROPIC_DEFAULT_HAIKU_MODEL: 'claude-haiku-4-5',
        API_TIMEOUT_MS: '300000',
        PATH: '/tmp/must-be-dropped',
      },
    }), 'https://hyper.example.com', null, 1, 1, '主力中转', 1)

    // 2. Claude relay without explicit model -> falls back to default Claude models
    insert.run('c2', 'claude', 'Plain Relay', JSON.stringify({
      env: {
        ANTHROPIC_BASE_URL: 'https://plain.example.com',
        ANTHROPIC_API_KEY: 'sk-claude-secret-2',
      },
    }), null, null, 2, 2, null, 0)

    // 3. Codex with same name "Hyper API" (different protocol!), modelCatalog, and TOML
    insert.run('x1', 'codex', 'Hyper API', JSON.stringify({
      auth: { OPENAI_API_KEY: 'sk-codex-secret-1' },
      config: 'model = "gpt-5.4"\nmodel_provider = "custom"\n[model_providers.custom]\nwire_api = "responses"\nbase_url = "https://hyper.example.com/v1"\n',
      modelCatalog: {
        models: [
          { model: 'gpt-5.4', displayName: 'GPT-5.4', contextWindow: 272000, reasoningLevels: ['low', 'high'] },
          { model: 'gpt-5.4-mini', displayName: 'GPT-5.4 Mini' },
        ],
      },
    }), null, null, 3, 1, null, 0)

    // 4. DSH local openai-completions without API key
    insert.run('d1', 'dsh', 'Local Magpie', JSON.stringify({
      api: 'openai-completions',
      baseURL: 'http://127.0.0.1:3425/v1',
      models: {
        'custom/gpt-6': { id: 'custom/gpt-6', name: 'GPT-6 Local', contextWindow: 872000, maxTokens: 64000, reasoning: true },
      },
      options: { baseURL: 'http://127.0.0.1:3425/v1', apiKey: '' },
    }), null, null, 4, 1, null, 0)

    // 5. Unsupported app_type and official empty entry
    insert.run('g1', 'gemini', 'Google Official', JSON.stringify({ env: {} }), null, 'official', 5, 1, null, 0)
    insert.run('c3', 'claude', 'Missing Key', JSON.stringify({ env: { ANTHROPIC_BASE_URL: 'https://nokey.example.com' } }), null, null, 6, 3, null, 0)

    db.close()

    const { sourceKind, providers } = await readCcSwitchProviders(dbPath)
    assert.equal(sourceKind, 'sqlite')
    assert.equal(providers.length, 6)

    const c1 = providers.find(p => p.sourceKey === 'claude:c1')!
    assert.equal(c1.importable, true)
    assert.equal(c1.protocol, 'anthropic-messages')
    assert.equal(c1.apiKey, 'sk-claude-secret-1')
    assert.deepEqual(c1.modelMapping, { sonnet: 'claude-sonnet-4-6', haiku: 'claude-haiku-4-5' })
    assert.deepEqual(c1.customEnv, { API_TIMEOUT_MS: '300000' })
    assert.equal(c1.defaultModel, 'claude-opus-4-6')

    const c2 = providers.find(p => p.sourceKey === 'claude:c2')!
    assert.equal(c2.importable, true)
    assert.ok(c2.models.length >= 3)

    const x1 = providers.find(p => p.sourceKey === 'codex:x1')!
    assert.equal(x1.importable, true)
    assert.equal(x1.protocol, 'openai-responses')
    assert.equal(x1.baseUrl, 'https://hyper.example.com/v1')
    assert.equal(x1.models.length, 2)
    assert.equal(x1.models[0]!.id, 'gpt-5.4')

    const d1 = providers.find(p => p.sourceKey === 'dsh:d1')!
    assert.equal(d1.importable, true)
    assert.equal(d1.isLocal, true)
    assert.equal(d1.protocol, 'openai-completions')
    assert.deepEqual(d1.targetAgents, ['pi'])
    assert.equal(d1.models[0]!.contextWindow, 872000)

    const g1 = providers.find(p => p.sourceKey === 'gemini:g1')!
    assert.equal(g1.importable, false)
    assert.match(g1.skipReason ?? '', /暂不支持/)

    const c3 = providers.find(p => p.sourceKey === 'claude:c3')!
    assert.equal(c3.importable, false)
    assert.match(c3.skipReason ?? '', /API Key/)

    // Every importable entry passes strict Kona provider validation
    for (const item of providers.filter(p => p.importable)) {
      const validated = validateStoredModelProvider({
        id: randomUUID(),
        name: item.name,
        protocol: item.protocol!,
        baseUrl: item.baseUrl,
        enabled: true,
        targetAgents: item.targetAgents,
        defaultModel: item.defaultModel,
        models: item.models,
        ...(item.modelMapping ? { modelMapping: item.modelMapping } : {}),
        ...(item.customEnv ? { customEnv: item.customEnv } : {}),
        ...(item.websiteUrl ? { websiteUrl: item.websiteUrl } : {}),
        ...(item.notes ? { notes: item.notes } : {}),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }, { strict: true })
      assert.equal(validated.name, item.name)
    }

    // Preview must never leak plaintext keys and matches conflicts by protocol
    const existing: ModelProvider[] = [{
      id: randomUUID(),
      name: 'Hyper API',
      protocol: 'anthropic-messages',
      baseUrl: 'https://hyper.example.com',
      enabled: true,
      hasApiKey: true,
      targetAgents: ['claude'],
      defaultModel: 'claude-sonnet-4-6',
      models: [{ id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6', enabled: true }],
      createdAt: 1,
      updatedAt: 1,
    }]
    const preview = buildCcSwitchPreview(dbPath, 'default', sourceKind, providers, existing)
    const serialized = JSON.stringify(preview)
    assert.equal(serialized.includes('sk-claude-secret'), false)
    assert.equal(serialized.includes('sk-codex-secret'), false)
    assert.equal(preview.candidates.find(c => c.sourceKey === 'claude:c1')?.alreadyExists, true)
    assert.equal(preview.candidates.find(c => c.sourceKey === 'codex:x1')?.alreadyExists, false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('readCcSwitchProviders parses legacy JSON export structure', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kona-cc-switch-json-'))
  const jsonPath = join(dir, 'config.json')
  try {
    writeFileSync(jsonPath, JSON.stringify({
      claude: {
        current: 'p1',
        providers: {
          p1: {
            id: 'p1',
            name: 'DeepSeek Anthropic',
            settingsConfig: {
              env: {
                ANTHROPIC_BASE_URL: 'https://api.deepseek.com/anthropic',
                ANTHROPIC_AUTH_TOKEN: 'sk-json-secret',
                ANTHROPIC_MODEL: 'deepseek-chat',
              },
            },
          },
        },
      },
    }))
    const { sourceKind, providers } = await readCcSwitchProviders(jsonPath)
    assert.equal(sourceKind, 'json')
    assert.equal(providers.length, 1)
    assert.equal(providers[0]!.importable, true)
    assert.equal(providers[0]!.isCurrent, true)
    assert.equal(providers[0]!.defaultModel, 'deepseek-chat')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
