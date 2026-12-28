import type { UsageFact, UsageTotals } from '@kona/shared/usage-dashboard'

export const emptyUsageTotals = (): UsageTotals => ({ tokens: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, breakdown: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, unclassified: 0 }, cacheSampleInput: 0, cacheSampleRead: 0, records: 0, unknownRecords: 0, requests: 0, unknownRequests: 0, costUsd: 0, pricedTokens: 0, unpricedTokens: 0, unsplitTokens: 0, estimatedTokens: 0 })
export function addUsage(total: UsageTotals, fact: UsageFact, cost: number | null) {
  total.records++
  if (fact.requests === null) total.unknownRequests++; else { total.requests += fact.requests; if (fact.requestsComplete === false) total.unknownRequests++ }
  if (!fact.tokens) {
    total.cacheRead = null; total.cacheWrite = null
    if (fact.totalOnly) {
      total.tokens += fact.totalOnly; total.unsplitTokens += fact.totalOnly
      total.breakdown.unclassified += fact.totalOnly
      if (cost === null) total.unpricedTokens += fact.totalOnly
      else { total.costUsd += cost; total.pricedTokens += fact.totalOnly }
    } else {
      total.unknownRecords++
    }
    return
  }
  const t = fact.tokens
  total.tokens += t.total; total.input += t.input; total.output += t.output
  // Keep known categories even when another record lacks cache evidence.
  // Estimated streams retain their estimated split, but never enter cache samples.
  const read = t.cacheRead ?? 0, write = t.cacheWrite ?? 0, remainder = t.input - read - write
  total.breakdown.output += t.output; total.breakdown.cacheRead += read; total.breakdown.cacheWrite += write
  if (t.cacheRead !== null && t.cacheWrite !== null) total.breakdown.input += remainder
  else total.breakdown.unclassified += remainder
  total.cacheRead = total.cacheRead === null || t.cacheRead === null || fact.estimated ? null : total.cacheRead + t.cacheRead
  total.cacheWrite = total.cacheWrite === null || t.cacheWrite === null || fact.estimated ? null : total.cacheWrite + t.cacheWrite
  if (t.cacheRead !== null && !fact.estimated) { total.cacheSampleInput += t.input; total.cacheSampleRead += t.cacheRead }
  if (fact.estimated) total.estimatedTokens += t.total
  if (cost === null) total.unpricedTokens += t.total
  else { total.costUsd += cost; total.pricedTokens += t.total }
}
