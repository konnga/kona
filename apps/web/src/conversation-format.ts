import type { OutputProgress, OutputSample } from '@kona/shared/session-metrics'
import { t } from './i18n'

function validSample(sample: Partial<OutputSample> | undefined): OutputSample | null {
  if (!sample) return null
  const { output, durationMs } = sample
  if (!output || !Number.isSafeInteger(output) || output <= 0 || !durationMs || !Number.isFinite(durationMs) || durationMs <= 0) return null
  return { output, durationMs }
}

export function outputSpeed(decode: OutputSample | undefined, average: Partial<OutputSample> | undefined, scope: 'session' | 'turn') {
  const exact = validSample(decode)
  const sample = exact ?? validSample(average)
  if (!sample) return null
  const rate = sample.output * 1000 / sample.durationMs
  const value = rate < 0.05 ? '<0.1 tok/s' : rate.toFixed(1) + ' tok/s'
  const label = exact
    ? scope === 'session' ? t('会话平均生成速度') : t('本轮生成速度')
    : scope === 'session' ? t('最近一轮平均输出速度') : t('本轮平均输出速度')
  return { label, value, compact: exact ? value : t('整轮 {0}', { 0: value }), precise: exact !== null }
}

export function liveOutputSpeed(progress: OutputProgress | undefined, now: number) {
  if (!progress || !Number.isSafeInteger(progress.output) || progress.output <= 0
    || !Number.isSafeInteger(progress.startedAt) || progress.startedAt <= 0
    || !Number.isSafeInteger(progress.updatedAt) || progress.updatedAt < progress.startedAt
    || progress.updatedAt > now || now - progress.startedAt < 250) return null
  const rate = progress.output * 1000 / (now - progress.startedAt)
  const value = '≈' + (rate < 0.05 ? '<0.1' : rate.toFixed(1)) + ' tok/s'
  return { label: t('当前生成速度（估算）'), value, compact: value, precise: true }
}

export function conversationDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(Math.max(0, ms))} ms`
  const seconds = Math.ceil(Math.max(0, ms) / 1000), minutes = Math.floor(seconds / 60), hours = Math.floor(minutes / 60)
  return [hours ? t('{0} 小时', { 0: hours }) : '', minutes % 60 ? t('{0} 分', { 0: minutes % 60 }) : '', seconds % 60 || !minutes ? t('{0} 秒', { 0: seconds % 60 }) : ''].filter(Boolean).join(' ')
}
