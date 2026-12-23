import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { AgentProfileCredentials } from '@kona/desktop/main/agent-profile-credentials'
import { callRuntimeRequest } from '@kona/desktop/main/runtime-request'
import { Manager } from '@kona/service/manager'
import { Store } from '@kona/service/store'
import type { AgentId, Session } from '@kona/shared/protocol'

test('handoff and direct send after backend restarts restore API credentials before launching', async () => {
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
        const request = input as { method: string; secrets: Record<string, string>; id: string; agentId: AgentId; instruction: string; text: string }
        if (request.method === 'internal.profile-secrets') {
          for (const [id, key] of Object.entries(request.secrets)) manager.profiles.secret(id, key)
          return
        }
        if (request.method === 'sessions.get') return manager.detail(request.id)
        if (request.method === 'sessions.send') return manager.send(request.id, request.text)
        assert.equal(request.method, 'sessions.handoff')
        return manager.handoff(request.id, request.agentId, request.instruction)
      },
    }
    const target = await callRuntimeRequest({
      method: 'sessions.handoff', id: source.id, agentId: 'codex', instruction: 'Continue the task',
    }, { service, credentials, attachWorkbuddy: async () => { assert.fail('Codex must not request a WorkBuddy account') } }) as Session
    for (let i = 0; i < 200 && manager.sessionRuns(target.id)[0]?.status === 'running'; i++) {
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    assert.equal(manager.sessionRuns(target.id)[0]?.status, 'completed')
    assert.equal(target.handoffFrom, source.id)
    assert.equal(target.profileId, profile.id)
    assert.equal(target.model, 'handoff-model')
    assert.match(readFileSync(join(projectPath, 'report.md'), 'utf8'), /version-one/)

    await manager.close()
    manager = new Manager(new Store(dataHome), () => {})
    await manager.refreshAgents()
    await assert.rejects(() => manager.profiles.environment(profile.id, true), /加密密钥尚未连接/)
    await callRuntimeRequest({ method: 'sessions.send', id: target.id, text: 'Continue after restart' }, {
      service, credentials, attachWorkbuddy: async () => { assert.fail('Codex must not request a WorkBuddy account') },
    })
    for (let i = 0; i < 200 && manager.sessionRuns(target.id)[0]?.status === 'running'; i++) {
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    assert.equal(manager.sessionRuns(target.id).length, 2)
    assert.equal(manager.sessionRuns(target.id)[0]?.status, 'completed')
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
    await assert.rejects(() => callRuntimeRequest({ method: 'sessions.handoff' }, { service, credentials, attachWorkbuddy: async () => {} }), /unavailable/)
    assert(!dispatched.includes('sessions.handoff'))
  }
})

test('ordinary runtime reads do not require the credential vault', async () => {
  const snapshot = { sessions: [] }
  const credentials = { all: async () => { assert.fail('A snapshot must not read credentials') } }
  const service = { call: async (input: unknown) => { assert.deepEqual(input, { method: 'snapshot' }); return snapshot } }
  assert.equal(await callRuntimeRequest({ method: 'snapshot' }, { service, credentials, attachWorkbuddy: async () => {} }), snapshot)
})

for (const mode of ['apply', 'resume'] as const) test(`queue ${mode} after restart restores the bound API profile despite a different default`, async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-queue-credentials-'))
  const cwd = join(home, 'project'), data = join(home, 'data'), command = join(home, 'codex')
  mkdirSync(cwd)
  const git = (args: string[]) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe' })
  git(['init', '-qb', 'main'])
  writeFileSync(join(cwd, 'README.md'), 'queue fixture\n')
  git(['add', '.']); git(['commit', '-qm', 'baseline'])
  writeFileSync(command, [
    '#!/usr/bin/env node',
    'if (!process.argv.includes("--version") && process.env.KONA_MODEL_KEY !== "queue-test-key") throw new Error("Bound API profile missing")',
    `process.env.KONA_RUN_FIXTURE_HOME = ${JSON.stringify(join(home, 'history'))}`,
    `await import(${JSON.stringify(new URL('./fixtures/run-result-agent.mjs', import.meta.url).href)})`,
  ].join('\n'), { mode: 0o755 })
  let manager = new Manager(new Store(data), () => {})
  try {
    await manager.configureAgent('codex', command)
    const project = await manager.addProject(cwd)
    const api = await manager.addAgentProfile({ id: randomUUID(), agentId: 'codex', name: 'Queue API', kind: 'api', endpoint: 'https://example.invalid/v1', model: 'queue-model', createdAt: 1 })
    await manager.selectAgentProfile('codex', api.id)
    const parent = await manager.createTask({ projectId: project.id, agentId: 'codex', title: 'Parent', goal: 'Goal', plan: '', historyMode: 'local' })
    const delegation = await manager.prepareDelegation(parent.id, parent.revision, { title: 'Child', goal: 'Write report', plan: '', agentId: 'codex', model: '', historyMode: 'local' })
    const child = await manager.applyDelegation(parent.id, delegation.id)
    if (mode === 'resume') {
      const plan = await manager.prepareTaskQueue(parent.id, manager.store.tasks.get(parent.id).revision, [child.id], 1)
      // Persist an approved batch at the pre-dispatch crash boundary.
      manager.store.taskQueue.enqueue(parent.id, 1, plan.entries)
    }
    await manager.selectAgentProfile('codex', '')
    await manager.close()
    manager = new Manager(new Store(data), () => {})
    await manager.refreshAgents()
    await assert.rejects(() => manager.profiles.environment(api.id, true), /加密密钥尚未连接/)
    const service = { call: async (raw: unknown): Promise<unknown> => {
      const input = raw as { method: string; secrets: Record<string, string>; parentId: string; planId: string; batchId: string; revision: number; action: 'resume' }
      if (input.method === 'internal.profile-secrets') {
        for (const [id, key] of Object.entries(input.secrets)) manager.profiles.secret(id, key)
        return
      }
      if (input.method === 'tasks.queue-apply') return manager.applyTaskQueue(input.parentId, input.planId)
      assert.equal(input.method, 'tasks.queue-control')
      return manager.controlTaskQueue(input.parentId, input.batchId, input.revision, input.action)
    } }
    const host = { service, credentials: { all: async () => ({ [api.id]: 'queue-test-key' }) }, attachWorkbuddy: async () => { assert.fail('Queue must use its bound accounts') } }
    if (mode === 'apply') {
      const plan = await manager.prepareTaskQueue(parent.id, manager.store.tasks.get(parent.id).revision, [child.id], 1)
      await callRuntimeRequest({ method: 'tasks.queue-apply', parentId: parent.id, planId: plan.id }, host)
    } else {
      const batch = manager.taskQueueView(parent.id).batch!
      assert.equal(batch.status, 'paused')
      await callRuntimeRequest({ method: 'tasks.queue-control', parentId: parent.id, batchId: batch.id, revision: batch.revision, action: 'resume' }, host)
    }
    for (let i = 0; i < 300 && manager.taskQueueView(parent.id).batch?.entries[0]?.state !== 'completed'; i++) {
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    assert.equal(manager.taskQueueView(parent.id).batch?.entries[0]?.state, 'completed')
    const session = manager.store.session(child.currentSessionId)
    assert.equal(session.profileId, api.id)
    assert.equal(manager.profiles.selected('codex'), '')
    assert.match(readFileSync(join(session.cwd, 'report.md'), 'utf8'), /version-one/)
  } finally {
    await manager.close()
    rmSync(home, { recursive: true, force: true })
  }
})
