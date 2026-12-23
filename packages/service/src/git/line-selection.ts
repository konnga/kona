import { t } from '@kona/shared/i18n'
import { createHash } from 'node:crypto'
import type { GitChangeLine, GitHunk, GitSide } from '@kona/shared/git'

export function changeLines(patch: string, hunks: GitHunk[]): GitChangeLine[] {
  const rows = patch.split('\n'), result: GitChangeLine[] = []
  for (const hunk of hunks) for (let at = hunk.headerLine + 1; at < hunk.endLine; at++) {
    if (rows[at]?.startsWith('+') || rows[at]?.startsWith('-')) result.push({ id: createHash('sha256').update(JSON.stringify([hunk.id, at])).digest('hex'), patchLine: at })
  }
  return result
}

// Apply exact, validated diff rows to the current index blob. Do not ask Git to
// find similar context or run clean filters again on already normalized bytes.
export function selectedContent(source: Buffer, patch: string, hunks: GitHunk[], side: GitSide, selected: Set<number>): Buffer {
  const text = source.toString('utf8')
  if (source.includes(0) || !Buffer.from(text).equals(source)) throw new Error(t('暂存内容不是 UTF-8 文本，请使用整个文件操作。'))
  const input = text.match(/[^\n]*\n|[^\n]+$/g) ?? [], rows = patch.split('\n'), output: string[] = []
  let cursor = 0
  for (const hunk of hunks) {
    const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(rows[hunk.headerLine]!)
    if (!match) throw new Error(t('差异范围无效，请刷新。'))
    const start = Number(match[side === 'staged' ? 3 : 1]), count = Number(match[side === 'staged' ? 4 : 2] ?? 1)
    const offset = count ? start - 1 : start
    if (offset < cursor || offset > input.length) throw new Error(t('差异位置与暂存内容不符，请刷新。'))
    while (cursor < offset) output.push(input[cursor++]!)
    for (let at = hunk.headerLine + 1; at < hunk.endLine; at++) {
      const row = rows[at]!, kind = row[0]
      if (row === '\\ No newline at end of file') continue
      if (![' ', '+', '-'].includes(kind ?? '')) throw new Error(t('差异行无效，请刷新。'))
      const value = row.slice(1) + (rows[at + 1] === '\\ No newline at end of file' ? '' : '\n')
      const added = kind === (side === 'staged' ? '-' : '+'), removed = kind === (side === 'staged' ? '+' : '-')
      if (!added) {
        if (input[cursor] !== value) throw new Error(t('差异内容与暂存版本不符，请刷新。'))
        cursor++
      }
      if (kind === ' ' || (removed && !selected.has(at)) || (added && selected.has(at))) output.push(value)
    }
    if (cursor !== offset + count) throw new Error(t('差异行数与暂存版本不符，请刷新。'))
  }
  while (cursor < input.length) output.push(input[cursor++]!)
  if (output.some((line, index) => index < output.length - 1 && !line.endsWith('\n'))) throw new Error(t('所选行会把无末尾换行的内容置于文件中间，请同时选择相关末行的删除与新增。'))
  const result = Buffer.from(output.join(''))
  if (source.equals(result)) throw new Error(t('所选行没有产生暂存变化，请重新选择。'))
  return result
}
