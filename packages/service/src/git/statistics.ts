import { t } from '@kona/shared/i18n'
import type { GitLineStats, GitLineTotals } from '@kona/shared/git'

export function addedLines(bytes: Buffer): GitLineStats {
  const binary = bytes.includes(0) || !Buffer.from(bytes.toString('utf8')).equals(bytes)
  let additions = 0
  if (!binary) {
    for (const byte of bytes) if (byte === 10) additions++
    if (bytes.length && bytes[bytes.length - 1] !== 10) additions++
  }
  return { additions, deletions: 0, binary }
}

export function parseGitNumstat(output: string): Map<string, GitLineStats> {
  const result = new Map<string, GitLineStats>()
  for (const record of output.split('\0').filter(Boolean)) {
    const match = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(record)
    if (!match) throw new Error(t('Git 行数统计格式不兼容。'))
    const binary = match[1] === '-' || match[2] === '-'
    result.set(match[3]!, { additions: binary ? 0 : Number(match[1]), deletions: binary ? 0 : Number(match[2]), binary })
  }
  return result
}

export function gitLineTotals(stats: Iterable<GitLineStats>): GitLineTotals {
  const totals = { additions: 0, deletions: 0 }
  for (const value of stats) {
    if (value.binary) continue
    totals.additions += value.additions
    totals.deletions += value.deletions
  }
  return totals
}
