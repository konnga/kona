import { t } from './i18n'
import type { AgentInfo } from './protocol'
export type NativeAccountAgent = 'codex' | 'claude'
export interface NativeAccountStatus {
  state: 'unknown' | 'signed-in' | 'signed-out' | 'signing-in' | 'error'
  checkedAt: number
  detail: string
  url?: string
}
export const nativeAccountAgent = (id: string): id is NativeAccountAgent => id === 'codex' || id === 'claude'
export function agentCanStart(agent: AgentInfo | undefined): boolean {
  return !!agent?.supported && agent.installation?.state !== 'installing' && agent.installed && agent.accountConnected !== false && (agent.selectedProfile?.kind === 'api' || !['signed-out', 'signing-in'].includes(agent.nativeAccount?.state ?? ''))
}
export function agentSetupStep(agent: AgentInfo | undefined) {
  if (!agent?.supported) return { kind: 'unsupported', label: t('接入尚未完成'), action: t('查看接入方式') } as const
  if (agent.installation?.state === 'installing') return { kind: 'install', label: t('正在安装'), action: t('查看安装') } as const
  if (!agent.installed) return { kind: 'install', label: t('未找到程序'), action: t('选择已有程序') } as const
  if (agent.nativeAccount?.state === 'signing-in') return { kind: 'login', label: t('等待完成登录'), action: t('查看登录') } as const
  if (agent.accountConnected === false || agent.nativeAccount?.state === 'signed-out' && agent.selectedProfile?.kind !== 'api') return { kind: 'login', label: t('需要登录'), action: t('登录账号') } as const
  if (agent.nativeAccount?.state === 'error' || agent.modelCheck?.status === 'failed' || agent.probe?.status === 'failed') return { kind: 'repair', label: t('上次检查未通过'), action: t('检查与修复') } as const
  return { kind: 'ready', label: agent.modelCheck?.status === 'passed' ? t('默认模型曾验证通过') : agent.selectedProfile?.kind === 'api' ? t('已配置模型服务') : t('沿用原生配置'), action: t('开始任务') } as const
}
export interface AgentSetupBridge {
  chooseAgentExecutable(): Promise<string | null>
  nativeAccountStatus(id: NativeAccountAgent): Promise<NativeAccountStatus>
  signInNativeAccount(id: NativeAccountAgent): Promise<void>
  cancelNativeAccountSignIn(id: NativeAccountAgent): Promise<void>
}
