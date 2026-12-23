import { t } from '@kona/shared/i18n'
import type { SessionDetail } from '@kona/shared/protocol'

export function supportsPrivateInput(header: string | string[] | undefined): boolean {
  return typeof header === 'string' && header.split(',').some(value => value.trim() === 'private-input-v1')
}

/** Older renderers treat every question as plain text; never send them a private field. */
export function sessionForClient(detail: SessionDetail, privateInput: boolean): SessionDetail {
  if (privateInput) return detail
  return { ...detail, items: detail.items.map(item => item.questions?.some(question => question.secret) ? {
    id: item.id, sessionId: item.sessionId, runId: item.runId, createdAt: item.createdAt,
    kind: 'notice' as const, state: 'done' as const,
    title: item.state === 'pending' ? t('需要新版 Kona 处理私密输入') : t('私密输入请求已结束'),
    text: item.state === 'pending' ? t('请使用支持私密输入的 Kona 窗口回答，或停止此任务。') : t('此窗口不显示私密输入表单。'),
  } : item) }
}
