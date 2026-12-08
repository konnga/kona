export function conversationDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(Math.max(0, ms))} ms`
  const seconds = Math.ceil(Math.max(0, ms) / 1000), minutes = Math.floor(seconds / 60), hours = Math.floor(minutes / 60)
  return [hours ? `${hours} 小时` : '', minutes % 60 ? `${minutes % 60} 分` : '', seconds % 60 || !minutes ? `${seconds % 60} 秒` : ''].filter(Boolean).join(' ')
}
