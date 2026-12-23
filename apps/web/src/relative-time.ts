import { intlLocale, t } from './i18n'

export function formatRelativeTime(timestamp: number, now = Date.now()) {
  if (!timestamp) return ''
  const minutes = Math.floor((now - timestamp) / 60_000)
  if (minutes < 1) return t('刚刚')
  if (minutes < 60) return t('{0} 分钟前', { 0: minutes })
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return t('{0} 小时前', { 0: hours })
  const days = Math.floor(hours / 24)
  if (days === 1) return t('昨天')
  if (days < 7) return t('{0} 天前', { 0: days })
  const date = new Date(timestamp)
  return new Intl.DateTimeFormat(intlLocale(), { month: 'numeric', day: 'numeric' }).format(date)
}
