import { t } from './i18n'
export function conversationDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(Math.max(0, ms))} ms`
  const seconds = Math.ceil(Math.max(0, ms) / 1000), minutes = Math.floor(seconds / 60), hours = Math.floor(minutes / 60)
  return [hours ? t('{0} 小时', { 0: hours }) : '', minutes % 60 ? t('{0} 分', { 0: minutes % 60 }) : '', seconds % 60 || !minutes ? t('{0} 秒', { 0: seconds % 60 }) : ''].filter(Boolean).join(' ')
}
