import type { ServiceClient } from './service-client'
import type { AgentProfileCredentials } from './agent-profile-credentials'
import type { SessionDetail } from '@kona/shared/protocol'
import type { WorkbuddyAgent } from '@kona/shared/workbuddy-account'
import { isWorkbuddyAgent } from '@kona/shared/workbuddy-runtime'

export interface RuntimeRequest { method: string; [key: string]: unknown }
interface RequestPreparation {
  service: Pick<ServiceClient, 'call'>
  credentials: Pick<AgentProfileCredentials, 'all'>
  providerCredentials?: Pick<AgentProfileCredentials, 'all'>
  attachWorkbuddy(id: WorkbuddyAgent, profileId?: string): Promise<void>
}
type AccountTarget = 'selected-id' | 'selected-agent' | 'session' | 'profile-selection' | 'queue' | 'providers'
const accountTargets: Readonly<Record<string, AccountTarget>> = {
  'agents.probe': 'selected-id',
  'agents.check-model': 'selected-id',
  'agents.models': 'selected-agent',
  'sessions.create': 'selected-agent',
  'sessions.handoff': 'selected-agent',
  'tasks.create': 'selected-agent',
  'sessions.send': 'session',
  'sessions.models': 'session',
  'agents.profile-select': 'profile-selection',
  'tasks.queue-apply': 'queue',
  'tasks.queue-control': 'queue',
  'providers.list': 'providers',
  'providers.test': 'providers',
  'providers.fetch-models': 'providers',
}

/** Account preparation is classified once for both API profiles and WorkBuddy. */
export async function prepareRuntimeRequest(request: RuntimeRequest, host: RequestPreparation): Promise<void> {
  if (request.method.startsWith('internal.')) throw new Error('Invalid renderer method')
  const target = Object.hasOwn(accountTargets, request.method) ? accountTargets[request.method] : undefined
  if (!target) return
  // Pausing/cancelling work must remain possible even when the credential vault is unavailable.
  if (request.method === 'tasks.queue-control' && request.action !== 'resume') return

  if (target === 'providers') {
    if (host.providerCredentials) {
      await host.service.call({ method: 'internal.provider-secrets', secrets: await host.providerCredentials.all() })
    }
    return
  }

  let id: unknown, profileId: string | undefined
  if (target === 'selected-id') id = request.id
  else if (target === 'selected-agent') id = request.agentId
  else if (target === 'session') {
    const { session } = await host.service.call({ method: 'sessions.get', id: request.id }) as SessionDetail
    id = session.agentId
    profileId = session.profileId ?? ''
  }
  // Queues launch their already-bound sessions in the backend. Restore API secrets
  // without substituting the currently selected WorkBuddy account for those bindings.
  if (isWorkbuddyAgent(id)) await host.attachWorkbuddy(id, profileId)
  await host.service.call({ method: 'internal.profile-secrets', secrets: await host.credentials.all() })
  if (host.providerCredentials) {
    await host.service.call({ method: 'internal.provider-secrets', secrets: await host.providerCredentials.all() })
  }
}

export async function callRuntimeRequest(request: RuntimeRequest, host: RequestPreparation): Promise<unknown> {
  await prepareRuntimeRequest(request, host)
  return host.service.call(request)
}
