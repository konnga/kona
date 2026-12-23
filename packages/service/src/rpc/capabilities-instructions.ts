import { z } from 'zod'
import { agentId } from '../agents/catalog'
import { fetchMcpMarketCandidates, searchMcpMarket, searchSkillMarket } from '../capability-market'
import { capabilityBatchSchema, capabilityMutationSchema, skillImportSchema } from '../capability-mutation-schema'
import { hash64, short, type RpcRouter } from './router'

export function registerCapabilityInstructionRoutes(router: RpcRouter): void {
  // Capabilities & skills/MCP management
  router
    .add('capabilities.edit', z.object({ method: z.literal('capabilities.edit'), id: short, revision: hash64, kind: z.enum(['skill', 'mcp']), itemId: hash64 }), (p, { manager }) => manager.capabilityEdit(p.id, p.revision, p.kind, p.itemId))
    .add('capabilities.groups', z.object({ method: z.literal('capabilities.groups') }).strict(), (_p, { manager }) => manager.skillGroups())
    .add('capabilities.groups-sync-skillbuddy', z.object({ method: z.literal('capabilities.groups-sync-skillbuddy') }).strict(), (_p, { manager }) => manager.syncSkillBuddyGroups())
    .add('capabilities.groups-save', z.object({
      method: z.literal('capabilities.groups-save'),
      revision: z.number().int().nonnegative(),
      groups: z.array(z.object({
        name: z.string().trim().min(1).max(120),
        description: z.string().max(200).optional(),
        skills: z.array(z.string().trim().min(1).max(200)).max(250),
      }).strict()).max(100),
    }).strict(), (p, { manager }) => manager.saveSkillGroups(p.revision, p.groups))
    .add('capabilities.context', z.object({ method: z.literal('capabilities.context'), agentId: short, projectId: short.nullable() }).strict(), (p, { manager }) => manager.capabilityContext(agentId(p.agentId), p.projectId))
    .add('capabilities.skill-import', z.object({ method: z.literal('capabilities.skill-import'), id: short, requestId: z.string().uuid(), revision: hash64, targetId: hash64, drafts: skillImportSchema }).strict(), (p, { manager }) => manager.prepareSkillImport(p.id, p.requestId, p.revision, p.targetId, p.drafts))
    .add('capabilities.batch-prepare', z.object({ method: z.literal('capabilities.batch-prepare'), id: short, requestId: z.string().uuid(), revision: hash64, input: capabilityBatchSchema }).strict(), (p, { manager }) => manager.prepareCapabilityBatch(p.id, p.requestId, p.revision, p.input))
    .add('capabilities.change-prepare', z.object({ method: z.literal('capabilities.change-prepare'), id: short, requestId: z.string().uuid(), revision: hash64, mutation: capabilityMutationSchema }), (p, { manager }) => manager.prepareCapabilityChange(p.id, p.requestId, p.revision, p.mutation))
    .add('capabilities.change-apply', z.object({ method: z.literal('capabilities.change-apply'), id: short, planId: z.string().uuid() }), (p, { manager }) => manager.applyCapabilityChange(p.id, p.planId))
    .add('capabilities.change-discard', z.object({ method: z.literal('capabilities.change-discard'), id: short, planId: z.string().uuid() }), (p, { manager }) => manager.discardCapabilityChange(p.id, p.planId))
    .add('capabilities.change-restore', z.object({ method: z.literal('capabilities.change-restore'), id: short, requestId: z.string().uuid(), recoveryId: z.string().uuid() }), (p, { manager }) => manager.prepareCapabilityRecovery(p.id, p.requestId, p.recoveryId))
    .add('capabilities.change-recoveries', z.object({ method: z.literal('capabilities.change-recoveries'), id: short }), (p, { manager }) => manager.capabilityRecoveries(p.id))
    .add('capabilities.runtime', z.object({ method: z.literal('capabilities.runtime'), id: short }), (p, { manager }) => manager.inspectCapabilityRuntime(p.id))
    .add('capabilities.toggle-prepare', z.object({ method: z.literal('capabilities.toggle-prepare'), id: short, requestId: z.string().uuid(), revision: hash64, mcpId: hash64, enabled: z.boolean() }), (p, { manager }) => manager.prepareMcpToggle(p.id, p.requestId, p.revision, p.mcpId, p.enabled))
    .add('capabilities.restore-prepare', z.object({ method: z.literal('capabilities.restore-prepare'), id: short, requestId: z.string().uuid(), recoveryId: z.string().uuid() }), (p, { manager }) => manager.prepareMcpRestore(p.id, p.requestId, p.recoveryId))
    .add('capabilities.apply', z.object({ method: z.literal('capabilities.apply'), id: short, planId: z.string().uuid() }), (p, { manager }) => manager.applyMcpConfiguration(p.id, p.planId))
    .add('capabilities.discard', z.object({ method: z.literal('capabilities.discard'), id: short, planId: z.string().uuid() }), (p, { manager }) => manager.discardMcpConfiguration(p.id, p.planId))
    .add('capabilities.recoveries', z.object({ method: z.literal('capabilities.recoveries'), id: short }), (p, { manager }) => manager.mcpConfigurationRecoveries(p.id))
    .add('capabilities.inspect', z.object({ method: z.literal('capabilities.inspect'), id: short, includeResources: z.boolean().optional() }).strict(), (p, { manager }) => manager.inspectAgentCapabilities(p.id, p.includeResources))
    .add('capabilities.cancel', z.object({ method: z.literal('capabilities.cancel'), id: short }).strict(), (p, { manager }) => manager.cancelCapabilityInspection(p.id))
    .add('capabilities.skill', z.object({ method: z.literal('capabilities.skill'), id: short, revision: hash64, skillId: hash64 }), (p, { manager }) => manager.readCapabilitySkill(p.id, p.revision, p.skillId))
    .add('capabilities.skill-bundle', z.object({ method: z.literal('capabilities.skill-bundle'), id: short, revision: hash64, skillId: hash64 }), (p, { manager }) => manager.readCapabilitySkillBundle(p.id, p.revision, p.skillId))
    .add('capabilities.skill-market-search', z.object({ method: z.literal('capabilities.skill-market-search'), source: z.enum(['skills-sh', 'skillhub', 'github']), query: z.string().max(120), page: z.number().int().min(1).max(40) }).strict(), (p) => searchSkillMarket(p.source, p.query, p.page))
    .add('capabilities.skill-market-fetch', z.object({
      method: z.literal('capabilities.skill-market-fetch'),
      choice: z.object({ path: z.string().min(1).max(4096), revision: hash64 }).strict().optional(),
      item: z.object({
        key: z.string().min(1).max(500),
        source: z.enum(['skills-sh', 'skillhub', 'github']),
        id: z.string().min(1).max(240),
        name: z.string().min(1).max(200),
        description: z.string().max(1200),
        repository: z.string().max(201),
        installs: z.number().int().nonnegative(),
        stars: z.number().int().nonnegative().nullable(),
        slug: z.string().max(120).optional(),
        namespace: z.string().max(120).optional(),
      }).strict(),
    }).strict(), (p, { manager }) => manager.inspectMarketSkill(p.item, p.choice))
    .add('capabilities.packages', z.object({ method: z.literal('capabilities.packages') }).strict(), (_p, { manager }) => manager.discoverLocalMcpPackages())
    .add('capabilities.mcp-market-search', z.object({ method: z.literal('capabilities.mcp-market-search'), query: z.string().max(200), page: z.number().int().min(1).max(40), source: z.enum(['modelscope', 'mcpso']).optional() }).strict(), (p) => searchMcpMarket(p.query, p.page, p.source))
    .add('capabilities.mcp-market-fetch', z.object({
      method: z.literal('capabilities.mcp-market-fetch'),
      item: z.object({
        source: z.enum(['modelscope', 'mcpso']).optional(),
        key: z.string().min(1).max(300),
        id: z.string().min(1).max(242),
        name: z.string().min(1).max(200),
        description: z.string().max(1500),
        publisher: z.string().max(200),
        tags: z.array(z.string().max(160)).max(16),
      }).strict(),
    }).strict(), (p) => fetchMcpMarketCandidates(p.item))

  // Instructions
  router
    .add('instructions.scan', z.object({ method: z.literal('instructions.scan') }).strict(), (_p, { manager }) => manager.scanInstructions())
    .add('instructions.read', z.object({ method: z.literal('instructions.read'), path: z.string().min(1).max(4096) }).strict(), (p, { manager }) => manager.readInstruction(p.path))
    .add('instructions.effective-chain', z.object({
      method: z.literal('instructions.effective-chain'),
      surface: z.object({ vendorId: short, productId: short, surfaceId: short }).strict(),
      projectRoot: z.string().min(1).max(4096),
      targetDirectory: z.string().min(1).max(4096),
      includeGlobal: z.boolean().optional(),
    }).strict(), (p, { manager }) => manager.effectiveInstructionChain(p.surface, p.projectRoot, p.targetDirectory, p.includeGlobal))
    .add('instructions.write-prepare', z.object({
      method: z.literal('instructions.write-prepare'),
      path: z.string().min(1).max(4096),
      content: z.string().max(1024 * 1024),
      expectedHash: z.string().max(128).nullable(),
    }).strict(), (p, { manager }) => manager.prepareInstructionWrite(p.path, p.content, p.expectedHash))
    .add('instructions.delete-prepare', z.object({
      method: z.literal('instructions.delete-prepare'),
      path: z.string().min(1).max(4096),
      expectedHash: z.string().max(128),
    }).strict(), (p, { manager }) => manager.prepareInstructionDelete(p.path, p.expectedHash))
    .add('instructions.bridge-prepare', z.object({
      method: z.literal('instructions.bridge-prepare'),
      sourcePath: z.string().min(1).max(4096),
      expectedHash: z.string().max(128),
    }).strict(), (p, { manager }) => manager.prepareInstructionBridge(p.sourcePath, p.expectedHash))
    .add('instructions.plan-apply', z.object({ method: z.literal('instructions.plan-apply'), planId: z.string().uuid() }).strict(), (p, { manager }) => manager.applyInstructionPlan(p.planId))
    .add('instructions.plan-discard', z.object({ method: z.literal('instructions.plan-discard'), planId: z.string().uuid() }).strict(), (p, { manager }) => manager.discardInstructionPlan(p.planId))
    .add('instructions.restore', z.object({ method: z.literal('instructions.restore'), operationId: z.string().uuid() }).strict(), (p, { manager }) => manager.restoreInstruction(p.operationId))
}
