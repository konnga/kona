import { t } from './i18n'
import type { InstructionBinding, InstructionRuleProfile } from '@kona/shared/agent-instructions'

export interface DiffRow {
  kind: 'context' | 'add' | 'delete' | 'skip'
  oldLine?: number
  newLine?: number
  text: string
}

const PLATFORM_TO_KONA_AGENT: Record<string, string> = {
  'claude-code': 'claude',
  codex: 'codex',
  cursor: 'cursor',
  'deepseek-harness': 'dsh',
  opencode: 'opencode',
  pi: 'pi',
  codebuddy: 'codebuddy',
  'google-antigravity': 'antigravity',
  'gemini-cli': 'gemini',
  workbuddy: 'workbuddy',
  'workbuddy-ai': 'workbuddy-ai',
  zcode: 'zcode',
}

export function instructionAgentIconId(platformId: string | null | undefined, productId?: string): string {
  const key = platformId ?? productId ?? ''
  return PLATFORM_TO_KONA_AGENT[key] ?? key
}

export function evidenceLabel(evidence: InstructionRuleProfile['evidence'] | undefined): string {
  if (evidence === 'official') return t('官方规则')
  if (evidence === 'verified') return t('已验证')
  if (evidence === 'community') return t('社区规则')
  return t('未知规则')
}

export function bindingRoleLabel(role: InstructionBinding['role']): string {
  switch (role) {
    case 'primary': return t('主规则')
    case 'fallback': return t('回退规则')
    case 'shadowed': return t('已被遮蔽')
    case 'requires-config': return t('需配置启用')
    case 'unsupported': return t('未支持')
  }
}

export function formatInstructionSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function formatInstructionTime(timestamp: number): string {
  if (!timestamp) return ''
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(timestamp)
}

export function globalPathHint(path: string): string {
  const normalized = path.replaceAll('\\', '/')
  const parts = normalized.split('/').filter(Boolean)
  if (parts.length <= 2) return normalized
  return parts.slice(-3, -1).join('/')
}

function splitLines(text: string): string[] {
  if (!text) return []
  const normalized = text.replaceAll('\r\n', '\n')
  const lines = normalized.split('\n')
  if (lines.at(-1) === '') lines.pop()
  return lines
}

function collapseContext(rows: DiffRow[], radius = 3): DiffRow[] {
  const changed = new Set<number>()
  rows.forEach((row, index) => {
    if (row.kind === 'add' || row.kind === 'delete') {
      for (let i = Math.max(0, index - radius); i <= Math.min(rows.length - 1, index + radius); i++) {
        changed.add(i)
      }
    }
  })
  if (changed.size === 0) return rows.slice(0, 60)
  const output: DiffRow[] = []
  let skipped = 0
  for (let i = 0; i < rows.length; i++) {
    if (changed.has(i)) {
      if (skipped > 0) {
        output.push({ kind: 'skip', text: t('… 省略 {0} 行未变更内容 …', { 0: skipped }) })
        skipped = 0
      }
      output.push(rows[i]!)
    } else {
      skipped++
    }
  }
  if (skipped > 0) output.push({ kind: 'skip', text: t('… 省略 {0} 行未变更内容 …', { 0: skipped }) })
  return output
}

export function computeLineDiff(beforeText: string, afterText: string): DiffRow[] {
  const a = splitLines(beforeText)
  const b = splitLines(afterText)
  if (!a.length && !b.length) return []
  if (!a.length) return b.map((text, index) => ({ kind: 'add', newLine: index + 1, text }))
  if (!b.length) return a.map((text, index) => ({ kind: 'delete', oldLine: index + 1, text }))

  let prefix = 0
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++
  let suffix = 0
  while (
    suffix < a.length - prefix
    && suffix < b.length - prefix
    && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) suffix++

  const midA = a.slice(prefix, a.length - suffix)
  const midB = b.slice(prefix, b.length - suffix)

  const rows: DiffRow[] = []
  for (let i = 0; i < prefix; i++) {
    rows.push({ kind: 'context', oldLine: i + 1, newLine: i + 1, text: a[i]! })
  }

  if (midA.length * midB.length <= 200_000) {
    const m = midA.length
    const n = midB.length
    const dp = new Int32Array((m + 1) * (n + 1))
    const stride = n + 1
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        dp[i * stride + j] = midA[i] === midB[j]
          ? dp[(i + 1) * stride + (j + 1)]! + 1
          : Math.max(dp[(i + 1) * stride + j]!, dp[i * stride + (j + 1)]!)
      }
    }
    let i = 0
    let j = 0
    while (i < m || j < n) {
      if (i < m && j < n && midA[i] === midB[j]) {
        rows.push({ kind: 'context', oldLine: prefix + i + 1, newLine: prefix + j + 1, text: midA[i]! })
        i++
        j++
      } else if (j < n && (i === m || dp[i * stride + (j + 1)]! >= dp[(i + 1) * stride + j]!)) {
        rows.push({ kind: 'add', newLine: prefix + j + 1, text: midB[j]! })
        j++
      } else {
        rows.push({ kind: 'delete', oldLine: prefix + i + 1, text: midA[i]! })
        i++
      }
    }
  } else {
    midA.forEach((text, i) => rows.push({ kind: 'delete', oldLine: prefix + i + 1, text }))
    midB.forEach((text, j) => rows.push({ kind: 'add', newLine: prefix + j + 1, text }))
  }

  for (let s = 0; s < suffix; s++) {
    const oldIdx = a.length - suffix + s
    const newIdx = b.length - suffix + s
    rows.push({ kind: 'context', oldLine: oldIdx + 1, newLine: newIdx + 1, text: a[oldIdx]! })
  }

  return collapseContext(rows)
}
