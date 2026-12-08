import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { AgentProfileCredentials, callWithProfileCredentials } from '../src/main/agent-profile-credentials'
import { Manager } from '../src/service/manager'
import { Store } from '../src/service/store'
import type { AgentId, Session } from '../src/shared/protocol'

test('handoff after a backend restart restores the API credential before starting the target Agent', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-handoff-credentials-'))
  const projectPath = join(home, 'project'), dataHome = join(home, 'data'), command = join(home, 'codex-fixture')
  mkdirSync(projectPath)
  // A protocol fixture checks the actual child environment without calling a vendor.
  writeFileSync(command, [
    '#!/usr/bin/env node',
    'if (!process.argv.includes("--version") && process.env.KONA_MODEL_KEY !== "handoff-test-key") throw new Error("Profile key was not restored")',
    `process.env.KONA_RUN_FIXTURE_HOME = ${JSON.stringify(join(home, 'history'))}`,
    `await import(${JSON.stringify(new URL('./fixtures/run-result-agent.mjs', import.meta.url).href)})`,
  ].join('\n'), { mode: 0o755 })
  let savedCredentials: unknown = null
  const credentials = new AgentProfileCredentials({
    read: async () => savedCredentials,
    write: async value => { savedCredentials = value },
    clear: async () => { savedCredentials = null },
  })
  let manager = new Manager(new Store(dataHome), () => {})
  try {
    await manager.configureAgent('codex', command)
    const project = await manager.addProject(projectPath)
    const source = manager.store.createSession(project.id, 'claude')
    const profile = await manager.addAgentProfile({
      id: randomUUID(), agentId: 'codex', name: 'Handoff API', kind: 'api',
      endpoint: 'https://example.invalid/v1', model: 'handoff-model', createdAt: 1,
    })
    await credentials.update(profile.id, 'handoff-test-key')
    manager.profiles.secret(profile.id, 'handoff-test-key')
    await manager.selectAgentProfile('codex', profile.id)
    await manager.close()
    manager = new Manager(new Store(dataHome), () => {})
    await manager.refreshAgents()
    await assert.rejects(() => manager.profiles.environment(profile.id, true), /加密密钥尚未连接/)

    // Exercise the same credential gate as runtime:call, backed by the real Manager.
    const service = {
      async call(input: unknown): Promise<unknown> {
        const request = input as { method: string; secrets: Record<string, string>; id: string; agentId: AgentId; instruction: string }
        if (request.method === 'internal.profile-secrets') {
          for (const [id, key] of Object.entries(request.secrets)) manager.profiles.secret(id, key)
          return
        }
        assert.equal(request.method, 'sessions.handoff')
        return manager.handoff(request.id, request.agentId, request.instruction)
      },
    }
    const target = await callWithProfileCredentials(service, credentials, {
      method: 'sessions.handoff', id: source.id, agentId: 'codex', instruction: 'Continue the task',
    }) as Session
    for (let i = 0; i < 200 && manager.sessionRuns(target.id)[0]?.status === 'running'; i++) {
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    assert.equal(manager.sessionRuns(target.id)[0]?.status, 'completed')
    assert.equal(target.handoffFrom, source.id)
    assert.equal(target.profileId, profile.id)
    assert.equal(target.model, 'handoff-model')
    assert.match(readFileSync(join(projectPath, 'report.md'), 'utf8'), /version-one/)
  } finally {
    await manager.close()
    rmSync(home, { recursive: true, force: true })
  }
})

test('credential failures stop handoff before it can create or start a target session', async () => {
  for (const failure of ['read', 'inject']) {
    const dispatched: string[] = []
    const credentials = { all: async () => { if (failure === 'read') throw new Error('Vault unavailable'); return {} } }
    const service = { call: async (input: unknown) => {
      const { method } = input as { method: string }
      dispatched.push(method)
      if (method === 'internal.profile-secrets') throw new Error('Backend unavailable')
      assert.fail('Handoff must not be dispatched without credentials')
    } }
    await assert.rejects(() => callWithProfileCredentials(service, credentials, { method: 'sessions.handoff' }), /unavailable/)
    assert(!dispatched.includes('sessions.handoff'))
  }
})

test('ordinary runtime reads do not require the credential vault', async () => {
  const snapshot = { sessions: [] }
  const credentials = { all: async () => { assert.fail('A snapshot must not read credentials') } }
  const service = { call: async (input: unknown) => { assert.deepEqual(input, { method: 'snapshot' }); return snapshot } }
  assert.equal(await callWithProfileCredentials(service, credentials, { method: 'snapshot' }), snapshot)
})
