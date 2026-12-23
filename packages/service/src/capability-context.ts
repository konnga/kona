import { t } from '@kona/shared/i18n'
import { homedir } from 'node:os'
import type { CapabilityContext } from '@kona/shared/agent-capabilities'
import type { AgentId, Project } from '@kona/shared/protocol'
import { agentId } from './agents/catalog'

export function capabilityContext(id: string, projects: Project[]): CapabilityContext | null {
  const match = /^capability:(user|project):([^:]+)(?::([^:]+))?$/.exec(id)
  if (!match) return null
  const agent = agentId(match[2]!),
    project = match[1] === 'project' ? projects.find((item) => item.id === match[3]) : null
  if ((match[1] === 'project' && !project) || (match[1] === 'user' && match[3]))
    throw new Error(t('管理项目已不存在。'))
  return {
    id,
    projectId: project?.id ?? '',
    agentId: agent,
    state: 'idle',
    archived: false,
    cwd: project?.path ?? homedir(),
  }
}

export function capabilityContextId(agent: AgentId, projectId: string | null): string {
  return projectId ? 'capability:project:' + agent + ':' + projectId : 'capability:user:' + agent
}
