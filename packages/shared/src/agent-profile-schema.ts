import { z } from 'zod'
import { t } from './i18n'
import type { AgentProfile } from './agent-profiles'

export const profileSchema = z.object({
  id: z.string().uuid(),
  agentId: z.enum(['codex', 'claude', 'pi', 'dsh', 'zcode', 'workbuddy', 'workbuddy-ai']),
  name: z.string().trim().min(1).max(80),
  kind: z.enum(['native', 'api']),
  endpoint: z.string().max(2000),
  model: z.string().max(200),
  createdAt: z.number().finite(),
}).strict()

export function validateProfile(input: unknown): AgentProfile {
  const value = profileSchema.parse(input)
  if (value.kind === 'native' && !['codex', 'claude', 'workbuddy', 'workbuddy-ai'].includes(value.agentId)) {
    throw new Error(t('此 Agent 请使用 API 配置或原生环境。'))
  }
  if (value.kind === 'api') {
    if (value.agentId === 'workbuddy' || value.agentId === 'workbuddy-ai') {
      throw new Error(t('WorkBuddy 请选择独立登录账号。'))
    }
    const url = new URL(value.endpoint)
    if (
      url.username || url.password || url.search || url.hash
      || !['https:', 'http:'].includes(url.protocol)
      || (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    ) {
      throw new Error(t('服务地址须为 HTTPS，或本机 HTTP，且不能包含凭据或查询参数。'))
    }
    if (!value.model.trim() || /[\p{Cc}\p{Cf}]/u.test(value.model)) {
      throw new Error(t('请填写有效模型名称。'))
    }
    value.endpoint = url.href.replace(/\/$/, '')
  } else {
    value.endpoint = ''
    value.model = ''
  }
  return value
}
