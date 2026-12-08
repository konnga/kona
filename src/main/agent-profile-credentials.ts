import { z } from 'zod'
import type { CredentialStore } from './credential-store'
import type { ServiceClient } from './service-client'
const entries = z.record(z.string().uuid(), z.string().min(1).max(32768).refine(value => !/[\r\n\0]/.test(value)))
export class AgentProfileCredentials {
  private chain: Promise<unknown> = Promise.resolve()
  constructor(private store: CredentialStore) {}
  async all(): Promise<Record<string, string>> { const value = await this.store.read(); return value === null ? {} : entries.parse(value) }
  update(id: string, key: string | null) {
    const job = this.chain.then(async () => { const saved = await this.all(); if (key === null) delete saved[id]; else saved[id] = key; await this.store.write(entries.parse(saved)) })
    this.chain = job.catch(() => {}); return job
  }
}

const credentialMethods = new Set([
  'sessions.send', 'sessions.create', 'sessions.handoff', 'tasks.create',
  'agents.check-model', 'agents.models', 'agents.probe', 'agents.profile-select',
  'tasks.queue-apply', 'tasks.queue-control',
])

export async function callWithProfileCredentials(
  service: Pick<ServiceClient, 'call'>,
  credentials: Pick<AgentProfileCredentials, 'all'>,
  request: { method: string; [key: string]: unknown },
): Promise<unknown> {
  // A restarted backend has no API secrets. Hydrate before operations that can
  // launch an Agent, including handoff's backend-internal send.
  if (credentialMethods.has(request.method)) {
    const secrets = await credentials.all()
    await service.call({ method: 'internal.profile-secrets', secrets })
  }
  return service.call(request)
}
