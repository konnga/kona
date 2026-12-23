import { t } from './i18n'
export interface CodeReviewInput {
  id: string
  path: string
  side: 'old' | 'new'
  start: number
  end: number
  code: string
  offset: number
}

export interface CodeReview extends Omit<CodeReviewInput, 'offset'> {
  comment: string
  resolved: boolean
}

export interface CodeReviewPage { reviews: CodeReview[]; nextCursor: number | null }
export type PendingCodeReview = Pick<CodeReview, 'id' | 'path' | 'side' | 'start' | 'end'> & { sessionId: string }

export function reviewLocation(value: Pick<CodeReview, 'side' | 'start' | 'end'>): string {
  return t('{0}第 {1}{2} 行', { 0: value.side === 'old' ? t('原文件') : t('当前文件'), 1: value.start, 2: value.start === value.end ? '' : `–${value.end}` })
}

export function reviewExcerpt(code: string): string {
  return code.replace(/\r\n|\r/g, '\n').split('\n').map(line => `> ${line}`).join('\n')
}

export const REVIEW_COMMENT_PREFIX = t('\n修改建议：')

export function reviewAnchor(review: Pick<CodeReviewInput, 'path' | 'side' | 'start' | 'end'>): string {
  return t('文件 {0}，{1}', { 0: JSON.stringify(review.path), 1: reviewLocation(review) })
}

export function formatReviewComment(comment: string): string {
  return comment.replace(/\r\n|\r|\n/g, '\n  ')
}

export function submittedReviewComment(text: string, review: CodeReviewInput): string | null {
  const at = review.offset
  if (at < 0 || at >= text.length || (at > 0 && text[at - 1] !== '\n')) return null
  const index = /^\d{1,2}\. /.exec(text.slice(at, at + 4))
  if (!index) return null
  const heading = reviewAnchor(review)
  const excerpt = t('\n审阅片段：\n{0}{1}', { 0: reviewExcerpt(review.code), 1: REVIEW_COMMENT_PREFIX })
  const stale = t('（差异已变化，保留原审阅片段）')
  for (const prefix of [heading + excerpt, heading + stale + excerpt]) {
    const start = at + index[0].length
    if (!text.startsWith(prefix, start)) continue
    // The composer uses a blank line between blocks and indents blank lines within generated suggestions.
    const lines = text.slice(start + prefix.length).match(/^[^\n]*(?:\n[^\n]+)*/)?.[0] ?? ''
    const comment = lines.replace(/\n {2}/g, '\n').trim()
    return comment && comment.length <= 4000 ? comment : null
  }
  return null
}
