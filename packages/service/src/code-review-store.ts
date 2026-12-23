import { t } from '@kona/shared/i18n'
import type { DatabaseSync } from 'node:sqlite'
import type { CodeReview, CodeReviewPage, PendingCodeReview } from '@kona/shared/code-reviews'

export const CODE_REVIEW_SCHEMA = `
  CREATE TABLE IF NOT EXISTS code_reviews (
    seq INTEGER PRIMARY KEY, id TEXT NOT NULL, session_id TEXT NOT NULL REFERENCES sessions(id),
    run_id TEXT NOT NULL REFERENCES runs(id), path TEXT NOT NULL, side TEXT NOT NULL,
    start_line INTEGER NOT NULL, end_line INTEGER NOT NULL, code TEXT NOT NULL, comment TEXT NOT NULL,
    resolved INTEGER NOT NULL DEFAULT 0, UNIQUE(session_id, id)
  );
  CREATE INDEX IF NOT EXISTS code_reviews_session_seq ON code_reviews(session_id, seq);
  CREATE INDEX IF NOT EXISTS code_reviews_pending ON code_reviews(seq) WHERE resolved=0;
`

const pageSize = 25
const fields = 'id,path,side,start_line AS start,end_line AS end,code,comment,resolved'
type ReviewRow = Omit<CodeReview, 'resolved'> & { resolved: number }

export class CodeReviewStore {
  constructor(private db: DatabaseSync) {}

  add(sessionId: string, runId: string, reviews: Omit<CodeReview, 'resolved'>[]): void {
    if (!reviews.length) return
    const insert = this.db.prepare(`INSERT INTO code_reviews (id,session_id,run_id,path,side,start_line,end_line,code,comment)
      VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(session_id,id) DO NOTHING`)
    for (const review of reviews) insert.run(review.id, sessionId, runId, review.path, review.side, review.start, review.end, review.code, review.comment)
  }

  list(sessionId: string, before = Number.MAX_SAFE_INTEGER): CodeReviewPage {
    const rows = this.db.prepare(`SELECT seq,${fields} FROM code_reviews WHERE session_id=? AND seq<? ORDER BY seq DESC LIMIT ?`)
      .all(sessionId, before, pageSize + 1) as unknown as (ReviewRow & { seq: number })[]
    const page = rows.slice(0, pageSize)
    return {
      reviews: page.map(({ seq: _seq, resolved, ...review }) => ({ ...review, resolved: !!resolved })),
      nextCursor: rows.length > pageSize ? page.at(-1)!.seq : null,
    }
  }

  get(sessionId: string, id: string): CodeReview | null {
    const row = this.db.prepare(`SELECT ${fields} FROM code_reviews WHERE session_id=? AND id=?`).get(sessionId, id) as unknown as ReviewRow | undefined
    return row ? { ...row, resolved: !!row.resolved } : null
  }

  pending(): PendingCodeReview[] {
    return this.db.prepare(`SELECT r.id,r.session_id AS sessionId,r.path,r.side,r.start_line AS start,r.end_line AS end
      FROM code_reviews r JOIN sessions s ON s.id=r.session_id WHERE r.resolved=0 AND s.archived=0 ORDER BY r.seq DESC`)
      .all().map(row => ({ ...row })) as unknown as PendingCodeReview[]
  }

  resolve(sessionId: string, id: string, resolved: boolean): void {
    const result = this.db.prepare('UPDATE code_reviews SET resolved=? WHERE session_id=? AND id=?').run(resolved ? 1 : 0, sessionId, id)
    if (!result.changes) throw new Error(t('此会话没有这条代码批注。'))
  }
}
