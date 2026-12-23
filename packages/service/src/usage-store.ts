import type { DatabaseSync } from 'node:sqlite'
import type { UsageFile, UsageSourceStatus } from '@kona/shared/usage-dashboard'

export const USAGE_SCHEMA = `
CREATE TABLE IF NOT EXISTS usage_files (source TEXT NOT NULL,path TEXT NOT NULL,stamp TEXT NOT NULL,data TEXT NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(source,path));
CREATE TABLE IF NOT EXISTS usage_sources (id TEXT PRIMARY KEY,data TEXT NOT NULL);
`
export interface UsageRoot { id: string; agent: string; profileId: string; label: string; path: string; database?: string }
export interface IndexedUsageFile extends UsageFile { path: string; source: UsageRoot; updatedAt: number }
type CachedUsageFile = Omit<IndexedUsageFile, 'source'>
const MAX_CACHE_BYTES = 32 * 1024 * 1024
export class UsageStore {
  revision = 0
  private snapshots = new Map<string, { files: CachedUsageFile[]; bytes: number }>()
  private cachedBytes = 0
  constructor(private db: DatabaseSync) { db.exec(USAGE_SCHEMA) }
  private invalidate(source: string) {
    this.cachedBytes -= this.snapshots.get(source)?.bytes ?? 0
    this.snapshots.delete(source)
  }
  stamps(source: string) { return new Map(this.db.prepare('SELECT path,stamp FROM usage_files WHERE source=?').all(source).map(row => [String(row.path), String(row.stamp)])) }
  file(source: string, path: string): UsageFile | undefined { const row = this.db.prepare('SELECT data FROM usage_files WHERE source=? AND path=?').get(source, path); return row ? JSON.parse(String(row.data)) : undefined }
  replaceDatabase(root: UsageRoot, files: { path: string; file: UsageFile }[], stamp: string) {
    this.revision++
    this.invalidate(root.id)
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db.prepare("DELETE FROM usage_files WHERE source=? AND path LIKE 'database:%'").run(root.id)
      for (const entry of files) this.save(root, entry.path, stamp, entry.file)
      this.db.exec('COMMIT')
    } catch (error) { this.db.exec('ROLLBACK'); throw error }
  }
  save(root: UsageRoot, path: string, stamp: string, file: UsageFile) {
    this.revision++
    this.invalidate(root.id)
    this.db.prepare('INSERT INTO usage_files VALUES (?,?,?,?,?) ON CONFLICT(source,path) DO UPDATE SET stamp=excluded.stamp,data=excluded.data,updated_at=excluded.updated_at')
      .run(root.id, path, stamp, JSON.stringify(file), Date.now())
  }
  prune(root: UsageRoot, paths: Set<string>) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (const row of this.db.prepare('SELECT path FROM usage_files WHERE source=?').all(root.id)) if (!String(row.path).startsWith('database:') && !paths.has(String(row.path))) {
        this.revision++
        this.invalidate(root.id)
        this.db.prepare('DELETE FROM usage_files WHERE source=? AND path=?').run(root.id, String(row.path))
      }
      this.db.exec('COMMIT')
    } catch (error) { this.db.exec('ROLLBACK'); throw error }
  }
  status(root: UsageRoot, value: UsageSourceStatus) {
    const previous = this.statuses([root])[0]!
    const state = value.state ?? (value.issues.length ? value.files > 0 ? 'partial' : 'failed' : value.files ? 'success' : 'absent')
    const attemptedAt = value.updatedAt, succeededAt = state === 'success' ? attemptedAt : previous.succeededAt ?? null
    const next = { ...value, id: root.id, state, attemptedAt, succeededAt, updatedAt: succeededAt }
    this.db.prepare('INSERT INTO usage_sources VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(root.id, JSON.stringify(next))
  }
  statuses(roots: UsageRoot[]): UsageSourceStatus[] {
    return roots.map(root => {
      const row = this.db.prepare('SELECT data FROM usage_sources WHERE id=?').get(root.id)
      const value: UsageSourceStatus = row ? JSON.parse(String(row.data)) : { agent: root.agent, label: root.label, files: 0, updatedAt: null, issues: [] }
      // Old failed-at timestamps cannot be treated as successful collection evidence.
      const succeededAt = value.succeededAt ?? (!value.issues.length && value.files ? value.updatedAt : null)
      return { ...value, id: root.id, attemptedAt: value.attemptedAt ?? value.updatedAt, succeededAt, updatedAt: succeededAt, state: value.state ?? (value.updatedAt === null ? 'pending' : value.issues.length ? 'partial' : value.files ? 'success' : 'absent') }
    })
  }
  files(roots: UsageRoot[]): IndexedUsageFile[] {
    return roots.flatMap(root => {
      let cached = this.snapshots.get(root.id)
      if (cached) { this.snapshots.delete(root.id); this.snapshots.set(root.id, cached) }
      else {
        const rows = this.db.prepare('SELECT path,data,updated_at FROM usage_files WHERE source=? ORDER BY path').all(root.id)
        // Budget by serialized UTF-16 size; only numeric facts and existing index metadata are retained.
        cached = { bytes: rows.reduce((n, row) => n + String(row.data).length * 2 + 256, 256), files: rows.map(row => ({ ...JSON.parse(String(row.data)), path: String(row.path), updatedAt: Number(row.updated_at) })) }
        if (cached.bytes <= MAX_CACHE_BYTES) {
          while (this.cachedBytes + cached.bytes > MAX_CACHE_BYTES && this.snapshots.size) this.invalidate(this.snapshots.keys().next().value!)
          this.snapshots.set(root.id, cached); this.cachedBytes += cached.bytes
        }
      }
      return cached.files.map(file => ({ ...file, source: root }))
    })
  }
  runs() {
    // Only telemetry is selected from run_reports; message bodies and artifact content stay out of this module.
    return this.db.prepare(`SELECT r.id,r.session_id AS sessionId,r.started_at AS startedAt,r.ended_at AS endedAt,
      json_extract(p.data,'$.turnSummary') AS summary FROM runs r LEFT JOIN run_reports p ON p.run_id=r.id
      WHERE r.ended_at IS NOT NULL ORDER BY r.started_at`).all().map(row => ({ id: String(row.id), sessionId: String(row.sessionId), startedAt: Number(row.startedAt), endedAt: Number(row.endedAt), summary: row.summary ? JSON.parse(String(row.summary)) : null }))
  }
}
