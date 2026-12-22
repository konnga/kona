import { z } from 'zod'
import { agentId } from '../agents/catalog'
import { codexModelSelectionSchema } from '../agents/model-catalog'
import { sessionForClient } from '../client-capabilities'
import { codeReviewSchema, cols, rows, short, type RpcRouter } from './router'

export function registerSessionNativeRoutes(router: RpcRouter): void {
  // Snapshot & projects
  router
    .add('snapshot', z.object({ method: z.literal('snapshot') }), (_p, { manager }) => manager.snapshot())
    .add('projects.add', z.object({ method: z.literal('projects.add'), path: short }), (p, { manager }) => manager.addProject(p.path))
    .add('projects.remove', z.object({ method: z.literal('projects.remove'), id: short }), (p, { manager }) => manager.removeProject(p.id))

  // Sessions & conversation control
  router
    .add('sessions.create', z.object({ method: z.literal('sessions.create'), projectId: short, agentId: short, model: z.string().max(4096).optional(), isolated: z.boolean().optional(), historyMode: z.enum(['native', 'local']).optional() }), (p, { manager }) => manager.createSession({ projectId: p.projectId, agentId: agentId(p.agentId), ...(p.model ? { model: p.model } : {}), ...(p.isolated !== undefined ? { isolated: p.isolated } : {}), ...(p.historyMode ? { historyMode: p.historyMode } : {}) }))
    .add('sessions.get', z.object({ method: z.literal('sessions.get'), id: short }), (p, { manager, privateInput }) => sessionForClient(manager.detail(p.id), privateInput))
    .add('sessions.models', z.object({ method: z.literal('sessions.models'), id: short }), (p, { manager }) => manager.sessionModels(p.id))
    .add('sessions.send', z.object({ method: z.literal('sessions.send'), id: short, text: z.string().trim().max(200000), attachmentIds: z.array(z.string().uuid()).max(10).optional(), reviews: z.array(codeReviewSchema).max(100).optional(), codexSelection: codexModelSelectionSchema.optional(), executionMode: z.enum(['default', 'plan', 'auto', 'full-access']).optional() }), (p, { manager }) => {
      manager.orchestration.resetAutoDeliveryRounds(p.id)
      return manager.send(p.id, p.text, p.attachmentIds, p.reviews, p.codexSelection, p.executionMode)
    })
    .add('sessions.stop', z.object({ method: z.literal('sessions.stop'), id: short }), (p, { manager }) => manager.stop(p.id))
    .add('sessions.rename', z.object({ method: z.literal('sessions.rename'), id: short, title: z.string().trim().min(1).max(200) }), (p, { manager }) => manager.rename(p.id, p.title))
    .add('sessions.archive', z.object({ method: z.literal('sessions.archive'), id: short, archived: z.boolean() }), (p, { manager }) => manager.archive(p.id, p.archived))
    .add('sessions.delete', z.object({ method: z.literal('sessions.delete'), id: short }), (p, { manager }) => manager.deleteSession(p.id))
    .add('sessions.changes', z.object({ method: z.literal('sessions.changes'), id: short }), (p, { manager }) => manager.changes(p.id))
    .add('sessions.diff', z.object({ method: z.literal('sessions.diff'), id: short, path: z.string().min(1).max(4096) }), (p, { manager }) => manager.diff(p.id, p.path))
    .add('sessions.metrics', z.object({ method: z.literal('sessions.metrics'), id: short, refresh: z.boolean().optional() }), (p, { manager }) => manager.sessionMetrics(p.id, p.refresh))
    .add('sessions.gitSummary', z.object({ method: z.literal('sessions.gitSummary'), id: short, refresh: z.boolean().optional() }), (p, { manager }) => manager.sessionGit(p.id, p.refresh))
    .add('sessions.handoff', z.object({ method: z.literal('sessions.handoff'), id: short, agentId: short, instruction: z.string().max(20000) }), (p, { manager }) => manager.handoff(p.id, p.agentId, p.instruction))
    .add('sessions.steer', z.object({ method: z.literal('sessions.steer'), id: short, text: z.string().min(1).max(20000) }).strict(), (p, { manager }) => manager.steer(p.id, p.text))
    .add('sessions.fork', z.object({ method: z.literal('sessions.fork'), id: short, beforeItemId: short, editedText: z.string().min(1).max(20000) }).strict(), (p, { manager }) => manager.forkSession(p.id, p.beforeItemId, p.editedText))
    .add('sessions.answer', z.object({
      method: z.literal('sessions.answer'),
      sessionId: short,
      requestId: short,
      allowed: z.boolean(),
      answers: z.record(z.string(), z.string().max(20000)).optional(),
      formValues: z.record(
        z.string().max(128),
        z.union([z.string().max(20000), z.number().finite(), z.boolean(), z.array(z.string().max(20000)).max(100)]),
      ).refine(value => Object.keys(value).length <= 30).optional(),
    }), (p, { manager, privateInput }) => manager.answer({ sessionId: p.sessionId, requestId: p.requestId, allowed: p.allowed, ...(p.answers ? { answers: p.answers } : {}), ...(p.formValues ? { formValues: p.formValues } : {}) }, privateInput))

  // Native history & takeover
  router
    .add('native.list', z.object({ method: z.literal('native.list'), projectId: short, agentId: short, cursor: z.string().min(1).max(10000).optional(), search: z.string().max(200).optional() }), (p, { manager }) => manager.nativeSessions({ projectId: p.projectId, agentId: agentId(p.agentId), ...(p.cursor ? { cursor: p.cursor } : {}), ...(p.search ? { search: p.search } : {}) }))
    .add('native.item', z.object({ method: z.literal('native.item'), projectId: short, agentId: z.enum(['codex', 'claude']), nativeId: z.string().min(1).max(4096), sessionId: short.optional(), turnId: short, itemId: short }).strict(), (p, { manager }) => manager.nativeItem({ projectId: p.projectId, agentId: p.agentId, nativeId: p.nativeId, turnId: p.turnId, itemId: p.itemId, ...(p.sessionId ? { sessionId: p.sessionId } : {}) }))
    .add('native.subagent', z.object({ method: z.literal('native.subagent'), projectId: short, agentId: z.literal('claude'), nativeId: z.string().min(1).max(4096), sessionId: short.optional(), subagentId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/) }).strict(), (p, { manager }) => manager.nativeSubagent({ projectId: p.projectId, agentId: p.agentId, nativeId: p.nativeId, subagentId: p.subagentId, ...(p.sessionId ? { sessionId: p.sessionId } : {}) }))
    .add('native.image', z.object({ method: z.literal('native.image'), projectId: short, agentId: z.enum(['codex', 'claude']), nativeId: z.string().min(1).max(4096), sessionId: short.optional(), turnId: short, itemId: short, index: z.number().int().min(0).max(19) }).strict(), (p, { manager }) => manager.nativeImage({ projectId: p.projectId, agentId: p.agentId, nativeId: p.nativeId, turnId: p.turnId, itemId: p.itemId, index: p.index, ...(p.sessionId ? { sessionId: p.sessionId } : {}) }))
    .add('native.read', z.object({ method: z.literal('native.read'), projectId: short, agentId: short, nativeId: z.string().min(1).max(4096), sessionId: short.optional(), cursor: z.string().min(1).max(10000).optional() }), (p, { manager }) => manager.nativeHistory({ projectId: p.projectId, agentId: agentId(p.agentId), nativeId: p.nativeId, ...(p.sessionId ? { sessionId: p.sessionId } : {}), ...(p.cursor ? { cursor: p.cursor } : {}) }))
    .add('native.link', z.object({ method: z.literal('native.link'), projectId: short, agentId: short, nativeId: z.string().min(1).max(4096) }), (p, { manager }) => manager.linkNativeSession({ projectId: p.projectId, agentId: agentId(p.agentId), nativeId: p.nativeId }))
    .add('native.takeover', z.object({ method: z.literal('native.takeover'), sessionId: short, turnId: short }).strict(), (p, { manager }) => manager.takeOverNativeTurn(p.sessionId, p.turnId))
    .add('native.stop', z.object({ method: z.literal('native.stop'), sessionId: short, turnId: short }).strict(), (p, { manager }) => manager.stopNativeTurn(p.sessionId, p.turnId))
    .add('native.hide', z.object({ method: z.literal('native.hide'), projectId: short, agentId: short, profileId: z.string().max(256), nativeId: short }), (p, { manager }) => manager.hideNativeThread(p.projectId, agentId(p.agentId), p.profileId, p.nativeId))

  // Runs, reviews, attachments & terminals
  router
    .add('runs.list', z.object({ method: z.literal('runs.list'), id: short, before: z.string().uuid().optional() }), (p, { manager }) => manager.sessionRuns(p.id, p.before))
    .add('runs.get', z.object({ method: z.literal('runs.get'), id: short, runId: z.string().uuid() }), (p, { manager }) => manager.runResults(p.id, p.runId))
    .add('runs.answer', z.object({ method: z.literal('runs.answer'), id: short, runId: z.string().uuid() }), (p, { manager }) => manager.runAnswer(p.id, p.runId))
    .add('runs.artifact', z.object({ method: z.literal('runs.artifact'), id: short, runId: z.string().uuid(), path: z.string().min(1).max(4096) }), (p, { manager }) => manager.runArtifact(p.id, p.runId, p.path))
    .add('runs.artifact-data', z.object({ method: z.literal('runs.artifact-data'), id: short, runId: z.string().uuid(), path: z.string().min(1).max(4096) }), (p, { manager }) => manager.runArtifactData(p.id, p.runId, p.path))
    .add('runs.evidence', z.object({ method: z.literal('runs.evidence'), id: short, runId: z.string().uuid(), key: z.string().min(1).max(500) }), (p, { manager }) => manager.runEvidence(p.id, p.runId, p.key))
    .add('reviews.list', z.object({ method: z.literal('reviews.list'), id: short, before: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional() }), (p, { manager }) => manager.codeReviews(p.id, p.before))
    .add('reviews.get', z.object({ method: z.literal('reviews.get'), id: short, reviewId: z.string().uuid() }), (p, { manager }) => manager.codeReview(p.id, p.reviewId))
    .add('reviews.resolve', z.object({ method: z.literal('reviews.resolve'), id: short, reviewId: z.string().uuid(), resolved: z.boolean() }), (p, { manager }) => manager.resolveCodeReview(p.id, p.reviewId, p.resolved))
    .add('attachments.read', z.object({ method: z.literal('attachments.read'), id: short, attachmentId: short }), (p, { manager }) => manager.readAttachment(p.id, p.attachmentId))
    .add('attachments.import', z.object({ method: z.literal('attachments.import'), name: z.string().min(1).max(255), data: z.string().max(13981016) }), (p, { manager }) => manager.importAttachment({ name: p.name, data: p.data }))
    .add('terminal.list', z.object({ method: z.literal('terminal.list'), id: short.optional() }), (p, { manager }) => manager.terminals(p.id))
    .add('terminal.open', z.object({ method: z.literal('terminal.open'), id: short, requestId: z.string().uuid(), cols, rows }), (p, { manager }) => manager.openTerminal(p.id, p.requestId, p.cols, p.rows))
    .add('terminal.read', z.object({ method: z.literal('terminal.read'), id: short, terminalId: z.string().uuid(), after: z.number().int().nonnegative().optional() }), (p, { manager }) => manager.readTerminal(p.id, p.terminalId, p.after))
    .add('terminal.write', z.object({ method: z.literal('terminal.write'), id: short, terminalId: z.string().uuid(), inputId: z.string().uuid(), data: z.string().min(1).max(16384) }), (p, { manager }) => manager.writeTerminal(p.id, p.terminalId, p.inputId, p.data))
    .add('terminal.resize', z.object({ method: z.literal('terminal.resize'), id: short, terminalId: z.string().uuid(), cols, rows }), (p, { manager }) => manager.resizeTerminal(p.id, p.terminalId, p.cols, p.rows))
    .add('terminal.close', z.object({ method: z.literal('terminal.close'), id: short, terminalId: z.string().uuid() }), (p, { manager }) => manager.closeTerminal(p.id, p.terminalId))
}
