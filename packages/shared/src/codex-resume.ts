import { t, liveI18n } from './i18n'
export const codexResumeMessages = liveI18n(() => ({
  occupied: t('消息未发送。其他 Codex 客户端仍占用这条会话，请在那里关闭会话后重试。'),
  closing: t('消息未发送。Codex 正在关闭这条会话，请稍后重试。'),
  active: t('消息未发送。请等待 Codex 当前轮次结束，或接手正在运行的轮次。'),
}))

export type CodexResumeBlock = keyof typeof codexResumeMessages
