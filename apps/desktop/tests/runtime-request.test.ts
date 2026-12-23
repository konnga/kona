import test from 'node:test'
import assert from 'node:assert/strict'
import { callRuntimeRequest, type RuntimeRequest } from '@kona/desktop/main/runtime-request'
import type { WorkbuddyAgent } from '@kona/shared/workbuddy-account'

test('existing WorkBuddy sessions use their bound account, including the original default account', async () => {
  for (const profileId of ['original-profile', '']) {
    const events: unknown[] = [], request = { method: 'sessions.send', id: 'old-session', text: 'continue' }
    const host = {
      service: { call: async (raw: unknown) => {
        const input = raw as RuntimeRequest
        events.push(input.method)
        if (input.method === 'sessions.get') return { session: { agentId: 'workbuddy', profileId } }
        return input.method === request.method ? 'sent' : undefined
      } },
      credentials: { all: async () => { events.push('vault'); return {} } },
      attachWorkbuddy: async (id: WorkbuddyAgent, bound?: string) => { events.push([id, bound]) },
    }
    assert.equal(await callRuntimeRequest(request, host), 'sent')
    assert.deepEqual(events, ['sessions.get', ['workbuddy', profileId], 'vault', 'internal.profile-secrets', 'sessions.send'])
  }
})

test('new work, handoff and model checks prepare the selected target before dispatch', async () => {
  const requests: RuntimeRequest[] = [
    { method: 'sessions.create', agentId: 'workbuddy-ai' },
    { method: 'sessions.handoff', agentId: 'workbuddy-ai' },
    { method: 'tasks.create', agentId: 'workbuddy-ai' },
    { method: 'agents.models', agentId: 'workbuddy-ai' },
    { method: 'agents.probe', id: 'workbuddy-ai' },
    { method: 'agents.check-model', id: 'workbuddy-ai' },
  ]
  for (const request of requests) {
    const events: unknown[] = []
    await callRuntimeRequest(request, {
      service: { call: async (input: unknown) => { events.push((input as RuntimeRequest).method) } },
      credentials: { all: async () => ({}) },
      attachWorkbuddy: async (id, profileId) => { events.push([id, profileId]) },
    })
    assert.deepEqual(events, [['workbuddy-ai', undefined], 'internal.profile-secrets', request.method])
  }
})

test('queue start and resume hydrate API credentials; pause, cancellation and reads do not need the vault', async () => {
  for (const request of [
    { method: 'tasks.queue-apply' }, { method: 'tasks.queue-control', action: 'resume' },
    { method: 'agents.profile-select', id: 'workbuddy', profileId: 'new-profile' },
  ]) {
    const calls: string[] = []
    await callRuntimeRequest(request, {
      service: { call: async (input: unknown) => { calls.push((input as RuntimeRequest).method) } },
      credentials: { all: async () => ({}) },
      attachWorkbuddy: async () => { assert.fail('A bound queue or profile selection must not attach the current default account') },
    })
    assert.deepEqual(calls, ['internal.profile-secrets', request.method])
  }
  for (const request of [
    { method: 'tasks.queue-control', action: 'pause' }, { method: 'tasks.queue-control', action: 'cancel' },
    { method: 'sessions.stop' }, { method: 'snapshot' }, { method: 'native.read' },
  ]) {
    const calls: string[] = []
    await callRuntimeRequest(request, {
      service: { call: async (input: unknown) => { calls.push((input as RuntimeRequest).method) } },
      credentials: { all: async () => { throw new Error('Vault unavailable') } },
      attachWorkbuddy: async () => { assert.fail('No login required') },
    })
    assert.deepEqual(calls, [request.method])
  }
})

test('unavailable account preparation and renderer internal requests never dispatch the operation', async () => {
  const calls: string[] = []
  const host = {
    service: { call: async (input: unknown) => { calls.push((input as RuntimeRequest).method) } },
    credentials: { all: async () => ({}) },
    attachWorkbuddy: async () => { throw new Error('WorkBuddy signed out') },
  }
  await assert.rejects(() => callRuntimeRequest({ method: 'sessions.handoff', agentId: 'workbuddy' }, host), /signed out/)
  await assert.rejects(() => callRuntimeRequest({ method: 'internal.profile-secrets' }, host), /Invalid renderer/)
  assert.deepEqual(calls, [])
})
