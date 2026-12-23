import { z } from 'zod'
import { agentId } from '../agents/catalog'
import { presetDefaults, presetSelection, short, type RpcRouter } from './router'

export function registerTaskPresetRoutes(router: RpcRouter): void {
  // Task presets
  router
    .add('presets.list', z.object({ method: z.literal('presets.list') }), (_p, { manager }) => manager.taskPresets())
    .add('presets.role-save', z.object({
      method: z.literal('presets.role-save'),
      id: z.string().uuid().nullable(),
      revision: z.number().int().positive().nullable(),
      input: z.object({
        ...presetDefaults,
        name: z.string().min(1).max(100),
        instructions: z.string().min(1).max(12000),
        capabilities: z.object({ skills: z.array(z.string().min(1).max(128)).max(30), mcp: z.array(z.string().min(1).max(128)).max(30) }).optional(),
      }).strict(),
    }), (p, { manager }) => manager.saveAgentRole(p.id, p.revision, { ...p.input, agentId: agentId(p.input.agentId) }))
    .add('presets.template-save', z.object({
      method: z.literal('presets.template-save'),
      id: z.string().uuid().nullable(),
      revision: z.number().int().positive().nullable(),
      input: z.object({
        ...presetDefaults,
        name: z.string().min(1).max(100),
        title: z.string().min(1).max(200),
        goal: z.string().min(1).max(20000),
        plan: z.string().max(20000),
        isolated: z.boolean(),
        roleId: z.string().uuid().nullable(),
      }).strict(),
    }), (p, { manager }) => manager.saveTaskTemplate(p.id, p.revision, { ...p.input, agentId: agentId(p.input.agentId) }))
    .add('presets.archive', z.object({ method: z.literal('presets.archive'), kind: z.enum(['role', 'template']), id: z.string().uuid(), revision: z.number().int().positive(), archived: z.boolean() }), (p, { manager }) => manager.archiveTaskPreset(p.kind, p.id, p.revision, p.archived))

  // Tasks, delegations, queues & receipts
  router
    .add('tasks.create', z.object({ method: z.literal('tasks.create'), presets: presetSelection.optional(), projectId: short, agentId: short, title: z.string().trim().min(1).max(200), goal: z.string().trim().min(1).max(20000), plan: z.string().max(20000), model: z.string().max(4096).optional(), isolated: z.boolean().optional(), historyMode: z.enum(['native', 'local']).optional() }), (p, { manager }) => manager.createTask({ ...(p.presets ? { presets: p.presets } : {}), projectId: p.projectId, agentId: agentId(p.agentId), title: p.title, goal: p.goal, plan: p.plan, ...(p.model !== undefined ? { model: p.model } : {}), ...(p.isolated !== undefined ? { isolated: p.isolated } : {}), ...(p.historyMode ? { historyMode: p.historyMode } : {}) }))
    .add('tasks.get', z.object({ method: z.literal('tasks.get'), id: short }), (p, { manager }) => manager.task(p.id))
    .add('tasks.edit', z.object({ method: z.literal('tasks.edit'), id: short, revision: z.number().int().positive(), content: z.object({ title: z.string().trim().min(1).max(200), goal: z.string().trim().min(1).max(20000), plan: z.string().max(20000) }) }), (p, { manager }) => manager.editTask(p.id, p.revision, p.content))
    .add('tasks.link', z.object({ method: z.literal('tasks.link'), id: short, revision: z.number().int().positive(), sessionId: short }), (p, { manager }) => manager.linkTaskSession(p.id, p.revision, p.sessionId))
    .add('tasks.transition', z.object({ method: z.literal('tasks.transition'), id: short, revision: z.number().int().positive(), action: z.enum(['review', 'accept', 'reopen']), note: z.string().max(4000).optional() }), (p, { manager }) => manager.transitionTask(p.id, p.revision, p.action, p.note))
    .add('tasks.result-receipt', z.object({ method: z.literal('tasks.result-receipt'), id: short, runId: z.string().uuid() }), (p, { manager }) => manager.taskResultReceipt(p.id, p.runId))
    .add('tasks.artifact', z.object({ method: z.literal('tasks.artifact'), id: short, receiptId: z.string().uuid(), path: z.string().min(1).max(4096) }), (p, { manager }) => manager.taskArtifact(p.id, p.receiptId, p.path))
    .add('tasks.artifact-data', z.object({ method: z.literal('tasks.artifact-data'), id: short, receiptId: z.string().uuid(), path: z.string().min(1).max(4096) }), (p, { manager }) => manager.taskArtifactData(p.id, p.receiptId, p.path))
    .add('tasks.delegate-prepare', z.object({
      method: z.literal('tasks.delegate-prepare'),
      parentId: short,
      revision: z.number().int().positive(),
      input: z.object({ presets: presetSelection.optional(), agentId: short, title: z.string().min(1).max(200), goal: z.string().min(1).max(20000), plan: z.string().max(20000), model: z.string().max(4096), historyMode: z.enum(['native', 'local']) }),
    }), (p, { manager }) => manager.prepareDelegation(p.parentId, p.revision, { title: p.input.title, goal: p.input.goal, plan: p.input.plan, model: p.input.model, historyMode: p.input.historyMode, agentId: agentId(p.input.agentId), ...(p.input.presets ? { presets: p.input.presets } : {}) }))
    .add('tasks.delegate-apply', z.object({ method: z.literal('tasks.delegate-apply'), parentId: short, planId: z.string().uuid() }), (p, { manager }) => manager.applyDelegation(p.parentId, p.planId))
    .add('tasks.delegate-discard', z.object({ method: z.literal('tasks.delegate-discard'), parentId: short, planId: z.string().uuid() }), (p, { manager }) => manager.discardDelegation(p.parentId, p.planId))
    .add('tasks.result-prepare', z.object({ method: z.literal('tasks.result-prepare'), childId: short, revision: z.number().int().positive(), summary: z.string().min(1).max(4000) }), (p, { manager }) => manager.prepareTaskResult(p.childId, p.revision, p.summary))
    .add('tasks.result-apply', z.object({ method: z.literal('tasks.result-apply'), childId: short, planId: z.string().uuid() }), (p, { manager }) => manager.applyTaskResult(p.childId, p.planId))
    .add('tasks.result-discard', z.object({ method: z.literal('tasks.result-discard'), childId: short, planId: z.string().uuid() }), (p, { manager }) => manager.discardTaskResult(p.childId, p.planId))
    .add('tasks.result-feedback', z.object({ method: z.literal('tasks.result-feedback'), parentId: short, childId: short }), (p, { manager }) => manager.taskResultFeedback(p.parentId, p.childId))
    .add('tasks.queue', z.object({ method: z.literal('tasks.queue'), parentId: short }), (p, { manager }) => manager.taskQueueView(p.parentId))
    .add('tasks.dependencies', z.object({ method: z.literal('tasks.dependencies'), childId: short, revision: z.number().int().positive(), dependencies: z.array(short).max(15) }), (p, { manager }) => manager.setTaskDependencies(p.childId, p.revision, p.dependencies))
    .add('tasks.queue-prepare', z.object({ method: z.literal('tasks.queue-prepare'), parentId: short, revision: z.number().int().positive(), taskIds: z.array(short).min(1).max(16), concurrency: z.number().int().min(1).max(4) }), (p, { manager }) => manager.prepareTaskQueue(p.parentId, p.revision, p.taskIds, p.concurrency))
    .add('tasks.queue-apply', z.object({ method: z.literal('tasks.queue-apply'), parentId: short, planId: z.string().uuid() }), (p, { manager }) => manager.applyTaskQueue(p.parentId, p.planId))
    .add('tasks.queue-discard', z.object({ method: z.literal('tasks.queue-discard'), parentId: short, planId: z.string().uuid() }), (p, { manager }) => manager.discardTaskQueue(p.parentId, p.planId))
    .add('tasks.queue-control', z.object({ method: z.literal('tasks.queue-control'), parentId: short, batchId: z.string().uuid(), revision: z.number().int().positive(), action: z.enum(['pause', 'resume', 'cancel']) }), (p, { manager }) => manager.controlTaskQueue(p.parentId, p.batchId, p.revision, p.action))
    .add('tasks.queue-cancel-entry', z.object({ method: z.literal('tasks.queue-cancel-entry'), parentId: short, entryId: z.string().uuid() }), (p, { manager }) => manager.cancelQueuedTask(p.parentId, p.entryId))
}
