import { t } from '@kona/shared/i18n'
import { outputSample, tokens } from './session-usage'
import { createHash, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { RunArtifact, RunEvidence, RunReport, TaskResultReceipt, WorkspaceSample } from '@kona/shared/run-results'
import { resultArtifacts, snapshotContentAllowed, validResultPath } from './run-results'

export const RUN_RESULT_SCHEMA = `
CREATE TABLE IF NOT EXISTS run_reports (run_id TEXT PRIMARY KEY REFERENCES runs(id),data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS run_evidence (run_id TEXT NOT NULL REFERENCES runs(id),key TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(run_id,key));
CREATE TABLE IF NOT EXISTS run_artifact_blobs (hash TEXT PRIMARY KEY,bytes BLOB NOT NULL);
CREATE INDEX IF NOT EXISTS run_reports_state ON run_reports(json_extract(data,'$.state'));
CREATE TABLE IF NOT EXISTS task_result_receipts (id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES tasks(id),run_id TEXT NOT NULL REFERENCES runs(id),data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS task_result_receipts_task ON task_result_receipts(task_id,run_id);
`
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
export class RunResultStore {
  constructor(private db: DatabaseSync) {}
  prepare(runId: string, task: RunReport['task'] = null) {
    const privateFiles = !!this.db.prepare(`SELECT 1 FROM run_reports p JOIN runs r ON r.id=p.run_id JOIN sessions s ON s.id=r.session_id
      WHERE json_extract(p.data,'$.privateInteraction')=1 AND (s.cwd=(SELECT cwd FROM sessions WHERE id=(SELECT session_id FROM runs WHERE id=?))
      OR r.session_id IN (SELECT session_id FROM task_sessions WHERE task_id=?)) LIMIT 1`).get(runId, task?.id ?? null)
    this.save({ runId, state: 'preparing', before: null, after: null, artifacts: [], nativeTurnId: null, notices: [], replies: [], task, privateInteraction: privateFiles })
  }
  report(runId: string): RunReport | null {
    const row = this.db.prepare('SELECT data FROM run_reports WHERE run_id=?').get(runId)
    if (!row) return null
    const value = JSON.parse(String(row.data)) as RunReport
    return { ...value, replies: value.replies ?? [], task: value.task ? { ...value.task, plan: value.task.plan ?? '' } : null }
  }
  private save(report: RunReport) { this.db.prepare('INSERT INTO run_reports VALUES (?,?) ON CONFLICT(run_id) DO UPDATE SET data=excluded.data').run(report.runId, JSON.stringify(report)) }
  privateInteraction(runId: string) {
    const report = this.report(runId)
    if (!report) return
    this.save({ ...report, privateInteraction: true, replies: [] })
    for (const item of this.evidence(runId)) this.record(runId, { ...item, contentHash: null })
  }
  taskReports(taskId: string): RunReport[] {
    const rows = this.db.prepare('SELECT p.run_id FROM run_reports p JOIN runs r ON r.id=p.run_id JOIN task_sessions s ON s.session_id=r.session_id WHERE s.task_id=? ORDER BY r.started_at,r.rowid LIMIT 201').all(taskId)
    if (rows.length > 200) throw new Error(t('任务超过 200 次运行，请创建后续任务后继续验收。'))
    return rows.flatMap(row => { const report = this.report(String(row.run_id)); return report ? [report] : [] })
  }
  baseline(runId: string, sample: WorkspaceSample) {
    const report = this.report(runId)
    if (report?.state === 'preparing') this.save({ ...report, before: sample })
  }
  nativeTurn(runId: string, id: string) {
    const report = this.report(runId)
    if (report?.state === 'preparing' && id && id.length <= 500 && !/[\p{Cc}\p{Cf}]/u.test(id)) this.save({ ...report, nativeTurnId: id })
  }
  turnSummary(runId: string, summary: NonNullable<RunReport['turnSummary']>, endItemId?: string) {
    const report = this.report(runId)
    if (!report) return
    const decode = outputSample(summary.decode?.output, summary.decode?.durationMs)
    const usage = summary.tokens && tokens(summary.tokens.input, summary.tokens.output, summary.tokens.cacheRead, summary.tokens.cacheWrite, false, summary.tokens.total)
    this.save({ ...report, ...(endItemId ? { turnEndItemId: endItemId } : {}), turnSummary: { status: summary.status,
      ...(summary.codexResumeBlock ? { codexResumeBlock: summary.codexResumeBlock } : {}),
      ...(Number.isFinite(summary.durationMs) && summary.durationMs! >= 0 ? { durationMs: summary.durationMs! } : {}),
      ...(Number.isFinite(summary.endedAt) ? { endedAt: summary.endedAt! } : {}),
      ...(decode ? { decode } : {}),
      ...(usage ? { tokens: usage, tokenScope: summary.tokenScope === 'main' ? 'main' as const : 'all' as const } : {}),
      ...(summary.fileChanges ? { fileChanges: summary.fileChanges } : {}),
    } })
  }
  nativeTurnSummaries(sessionId: string, turnIds: readonly string[]) {
    const found = new Map<string, { runId: string; endItemId?: string; summary: NonNullable<RunReport['turnSummary']> }>()
    for (const turnId of new Set(turnIds.slice(0, 100))) {
      const rows = this.db.prepare(`SELECT p.data FROM run_reports p JOIN runs r ON r.id=p.run_id
        WHERE r.session_id=? AND json_extract(p.data,'$.nativeTurnId')=? AND r.ended_at IS NOT NULL LIMIT 2`).all(sessionId, turnId)
      if (rows.length !== 1) continue
      const report = JSON.parse(String(rows[0]!.data)) as RunReport
      if (report.turnSummary && (report.turnEndItemId || report.turnSummary.fileChanges)) found.set(turnId, { runId: report.runId, ...(report.turnEndItemId ? { endItemId: report.turnEndItemId } : {}), summary: report.turnSummary })
    }
    return found
  }
  evidence(runId: string): RunEvidence[] {
    return this.db.prepare('SELECT data FROM run_evidence WHERE run_id=? ORDER BY rowid').all(runId).map(row => { const value = JSON.parse(String(row.data)) as RunEvidence; return { ...value, contentHash: value.contentHash ?? null } })
  }
  record(runId: string, input: RunEvidence) {
    if (!input.key || input.key.length > 500 || /[\p{Cc}\p{Cf}]/u.test(input.key)) return
    if (!this.db.prepare('SELECT 1 FROM run_evidence WHERE run_id=? AND key=?').get(runId, input.key)
      && Number(this.db.prepare('SELECT count(*) AS n FROM run_evidence WHERE run_id=?').get(runId)?.n) >= 500) {
      const report = this.report(runId), notice = t('工具记录超过 500 条，未完整保留。')
      if (report && !report.notices.includes(notice)) this.save({ ...report, notices: [...report.notices, notice] })
      return
    }
    // Select fields explicitly: command arguments and output are never persisted here.
    const data: RunEvidence = {
      key: input.key, kind: input.kind, tool: /^[a-zA-Z][a-zA-Z0-9_.:-]{0,100}$/.test(input.tool) ? input.tool : 'tool', state: input.state,
      exitCode: Number.isSafeInteger(input.exitCode) ? input.exitCode : null,
      durationMs: typeof input.durationMs === 'number' && Number.isFinite(input.durationMs) && input.durationMs >= 0 ? input.durationMs : null,
      paths: input.paths.filter(validResultPath).slice(0, 100), itemId: input.itemId,
      nativeTurnId: input.nativeTurnId, nativeItemId: input.nativeItemId,
      contentHash: !this.report(runId)?.privateInteraction && input.contentHash && /^[a-f0-9]{64}$/.test(input.contentHash) ? input.contentHash : null,
    }
    this.db.prepare('INSERT INTO run_evidence VALUES (?,?,?) ON CONFLICT(run_id,key) DO UPDATE SET data=excluded.data').run(runId, input.key, JSON.stringify(data))
  }
  finish(runId: string, after: WorkspaceSample, bytes: Map<string, Buffer>, replies: RunReport['replies'] = []) {
    const report = this.report(runId)
    if (!report || report.state !== 'preparing') return
    const evidence = this.evidence(runId)
    const before = report.before ?? { files: [], sampledAt: after.sampledAt, complete: false, notices: [t('执行前版本未采集。')] }
    const artifacts = resultArtifacts(before, after, evidence.filter(item => item.kind === 'file' && item.state === 'completed').flatMap(item => item.paths))
    let total = Number(this.db.prepare('SELECT coalesce(sum(length(bytes)),0) AS n FROM run_artifact_blobs').get()?.n)
    const notices = [...new Set([...report.notices, ...before.notices, ...after.notices])]
    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (const artifact of artifacts) {
        const content = bytes.get(artifact.path)
        if (!artifact.after || !content || hash(content) !== artifact.after.hash || report.privateInteraction || !snapshotContentAllowed(artifact.path)) continue
        const exists = this.db.prepare('SELECT 1 FROM run_artifact_blobs WHERE hash=?').get(artifact.after.hash)
        if (!exists && total + content.length > 256 * 1024 * 1024) { if (!notices.includes('快照存储达到 256 MB，部分文件仅保留版本。')) notices.push(t('快照存储达到 256 MB，部分文件仅保留版本。')); continue }
        if (!exists) { this.db.prepare('INSERT INTO run_artifact_blobs VALUES (?,?)').run(artifact.after.hash, content); total += content.length }
        artifact.snapshot = true
      }
      for (const item of evidence) if (item.state === 'running') this.record(runId, { ...item, state: 'unknown' })
      if (report.privateInteraction) notices.push(t('此任务或工作目录包含私密交互，仅保存文件版本和执行状态，不保留文件内容副本。'))
      this.save({ ...report, state: report.before ? 'captured' : 'unavailable', after, artifacts, notices, replies: report.privateInteraction ? [] : replies })
      this.db.exec('COMMIT')
    } catch (cause) { this.db.exec('ROLLBACK'); throw cause }
  }
  artifact(runId: string, path: string): Buffer {
    const file = this.report(runId)?.artifacts.find(file => file.path === path)
    if (!file?.snapshot || !file.after) throw new Error(t('此文件没有保存结束时的快照。'))
    const size = this.db.prepare('SELECT length(bytes) AS n FROM run_artifact_blobs WHERE hash=?').get(file.after.hash)?.n
    if (size !== file.after.size || file.after.size > 32 * 1024 * 1024) throw new Error(t('文件快照版本或大小无效。'))
    const row = this.db.prepare('SELECT bytes FROM run_artifact_blobs WHERE hash=?').get(file.after.hash)
    if (!row?.bytes) throw new Error(t('文件快照不可用。'))
    const bytes = Buffer.from(row.bytes as Uint8Array)
    if (bytes.length !== file.after.size || hash(bytes) !== file.after.hash) throw new Error(t('文件快照校验失败。'))
    return bytes
  }
  recover() {
    for (const row of this.db.prepare("SELECT p.data,r.status FROM run_reports p JOIN runs r ON r.id=p.run_id WHERE json_extract(p.data,'$.state')='preparing'").all()) {
      const report = JSON.parse(String(row.data)) as RunReport
      if (report.state !== 'preparing') continue
      this.save({ ...report, state: row.status === 'running' ? 'interrupted' : 'unavailable', notices: [...report.notices, row.status === 'running' ? t('后台曾中断，未取得执行结束版本。') : t('此运行的结束版本未采集。')] })
      for (const item of this.evidence(report.runId)) if (item.state === 'running') this.record(report.runId, { ...item, state: 'unknown' })
    }
  }
  unavailable(runId: string) {
    const report = this.report(runId)
    if (report?.state === 'preparing') this.save({ ...report, state: 'unavailable', notices: [...report.notices, t('执行结果采集未完成。')] })
  }
  receipt(taskId: string, runId: string): TaskResultReceipt | null {
    const row = this.db.prepare('SELECT data FROM task_result_receipts WHERE task_id=? AND run_id=? ORDER BY rowid DESC LIMIT 1').get(taskId, runId)
    return row ? JSON.parse(String(row.data)) as TaskResultReceipt : null
  }
  receiptById(taskId: string, id: string): TaskResultReceipt {
    const row = this.db.prepare('SELECT data FROM task_result_receipts WHERE id=? AND task_id=?').get(id, taskId)
    if (!row) throw new Error(t('验收结果不属于此任务。'))
    return JSON.parse(String(row.data)) as TaskResultReceipt
  }
  /** Called within TaskStore.transition's transaction. */
  saveReceipt(input: Omit<TaskResultReceipt, 'id'>, bytes: Map<string, Buffer>, privateFiles: boolean) {
    const files: RunArtifact[] = input.files.map(file => ({ ...file, snapshot: false }))
    let size = Number(this.db.prepare('SELECT coalesce(sum(length(bytes)),0) AS n FROM run_artifact_blobs').get()?.n)
    const notices = [...input.notices]
    for (const file of files) {
      const content = bytes.get(file.path)
      if (!content || !file.after || privateFiles || !snapshotContentAllowed(file.path)) continue
      if (hash(content) !== file.after.hash) throw new Error(t('结果文件版本校验失败。'))
      if (!this.db.prepare('SELECT 1 FROM run_artifact_blobs WHERE hash=?').get(file.after.hash)) {
        if (size + content.length > 256 * 1024 * 1024) { if (!notices.includes('文件快照空间已满，部分文件仅保留版本。')) notices.push(t('文件快照空间已满，部分文件仅保留版本。')); continue }
        this.db.prepare('INSERT INTO run_artifact_blobs VALUES (?,?)').run(file.after.hash, content); size += content.length
      }
      file.snapshot = true
    }
    if (privateFiles) notices.push(t('任务包含私密交互，文件内容不另存到验收记录。'))
    const receipt: TaskResultReceipt = { ...input, id: randomUUID(), files, notices }
    this.db.prepare('INSERT INTO task_result_receipts VALUES (?,?,?,?)').run(receipt.id, receipt.taskId, receipt.runId, JSON.stringify(receipt))
    return receipt
  }
  acceptReceipt(taskId: string, id: string) {
    const receipt = this.receiptById(taskId, id)
    this.db.prepare('UPDATE task_result_receipts SET data=? WHERE id=? AND task_id=?').run(JSON.stringify({ ...receipt, state: 'accepted' }), id, taskId)
  }
  receiptBytes(taskId: string, id: string, path: string): Buffer {
    const file = this.receiptById(taskId, id).files.find(file => file.path === path)
    if (!file?.snapshot || !file.after) throw new Error(t('此文件没有保留副本。'))
    const row = this.db.prepare('SELECT bytes FROM run_artifact_blobs WHERE hash=?').get(file.after.hash)
    if (!row?.bytes) throw new Error(t('验收文件副本不可用。'))
    const bytes = Buffer.from(row.bytes as Uint8Array)
    if (bytes.length !== file.after.size || bytes.length > 32 * 1024 * 1024 || hash(bytes) !== file.after.hash) throw new Error(t('验收文件校验失败。'))
    return bytes
  }
}
