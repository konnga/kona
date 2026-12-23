import { t } from '@kona/shared/i18n'
// Short-lived isolated passive collectors. No parser cursor or native body leaves this process.
import { createInterface } from 'node:readline'
import { usageAdapters } from './usage-adapters'
import { metricsFromBucket } from './usage-adapters/formats/local-metrics.js'
import { z } from 'zod'
const requestSchema = z.object({ id: z.string(), method: z.literal('collect'), params: z.object({ source: z.string().max(100), since: z.string().datetime(), dataDir: z.string().min(1).max(4096) }).strict() })
const text = (value: unknown, max: number) => typeof value === 'string' ? value.replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, max) : ''
const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0
for await (const line of createInterface({ input: process.stdin })) {
  let id = ''
  try {
    const raw = JSON.parse(line); id = typeof raw.id === 'string' ? raw.id : ''
    if (line.length > 10000) throw new Error('request too large')
    const request = requestSchema.parse(raw), { source, since, dataDir } = request.params
    if (!Object.hasOwn(usageAdapters, source)) throw new Error('unknown source')
    const { result } = await usageAdapters[source]!(since, dataDir)
    // A source error must not turn a prior non-empty snapshot into an empty success.
    if (result.error) { process.stdout.write(JSON.stringify({ id, result: { failed: true, source, error: t('原生用量未能完整读取，请检查该工具的登录、记录或兼容格式。') } }) + '\n'); continue }
    if (!Array.isArray(result.buckets) || result.buckets.length > 100000) throw new Error('too many rows')
    const buckets = result.buckets.map(row => {
      const metrics = metricsFromBucket(row)
      return { at: text(row.hour_start, 40), model: text(row.model, 500), project: text(row.project, 1000), collector: text(row.collector, 100),
        input: count(row.input_tokens), output: count(row.output_tokens), cacheRead: count(row.cached_input_tokens), cacheWrite: count(row.cache_creation_input_tokens), reasoning: count(row.reasoning_output_tokens),
        knownCacheRead: metrics.cacheReadTokens !== null, knownCacheWrite: metrics.cacheWriteTokens !== null,
        requests: metrics.requestCount ?? metrics.knownRequestCount, requestsComplete: metrics.requestCount !== null,
        ...(typeof row.reported_cost_usd === 'number' && Number.isFinite(row.reported_cost_usd) && row.reported_cost_usd >= 0 ? { reportedCostUsd: row.reported_cost_usd } : {}) }
    })
    const output = JSON.stringify({ id, result: { source, buckets, files: count(result.filesProcessed), skipped: !!result.skipped } })
    if (Buffer.byteLength(output) > 12 * 1024 * 1024) throw new Error('numeric snapshot too large')
    process.stdout.write(output + '\n')
  } catch { process.stdout.write(JSON.stringify({ id, result: { failed: true, error: t('此来源未完成采集，保留上次用量。') } }) + '\n') }
}
