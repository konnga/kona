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
  return `${value.side === 'old' ? '原文件' : '当前文件'}第 ${value.start}${value.start === value.end ? '' : `–${value.end}`} 行`
}

export function reviewExcerpt(code: string): string {
  return code.replace(/\r\n|\r/g, '\n').split('\n').map(line => `> ${line}`).join('\n')
}

export const REVIEW_COMMENT_PREFIX = '\n修改建议：'

export function reviewAnchor(review: Pick<CodeReviewInput, 'path' | 'side' | 'start' | 'end'>): string {
  return `文件 ${JSON.stringify(review.path)}，${reviewLocation(review)}`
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
  const excerpt = `\n审阅片段：\n${reviewExcerpt(review.code)}${REVIEW_COMMENT_PREFIX}`
  const stale = '（差异已变化，保留原审阅片段）'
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
