import { createInterface } from 'node:readline'
import { z } from 'zod'
import { prepareMcpToggleText } from './mcp-toggle'
import { TransferConflict, transferMcp } from './mcp-transfer'
import { editMcp, patchMcp } from './capability-patch'
import { skillMetadata } from './capability-scan'
import { inspectMarketSkill } from './capability-market'
import type { SkillMarketItem } from '../shared/capability-market'
import { discoverMcpPackages } from './mcp-discovery'
import { scanCapabilities } from './capability-scan'
const scan = z.object({ id: z.string(), method: z.literal('scan'), params: z.object({ agentId: z.enum(['codex', 'claude', 'pi', 'dsh', 'zcode', 'antigravity', 'workbuddy', 'workbuddy-ai', 'doubao', 'chatgpt']), cwd: z.string().max(4096), root: z.string().max(4096), konaHome: z.string().max(4096), nativeHome: z.string().max(4096).optional(), userOnly: z.boolean().optional(), projectOnly: z.boolean().optional(), includeResources: z.boolean().optional() }) })
const toggle = z.object({ id: z.string(), method: z.literal('toggle'), params: z.object({ text: z.string().max(1024 * 1024), path: z.string().max(4096), mcpId: z.string().regex(/^[a-f0-9]{64}$/), enabled: z.boolean() }) })
const manage = z.object({ id: z.string(), method: z.literal('manage'), params: z.record(z.string(), z.any()) })
const input = z.discriminatedUnion('method', [scan, toggle, manage, z.object({ id:z.string(), method:z.literal('market-bundle'), params:z.object({item:z.custom<SkillMarketItem>(), choice:z.object({path:z.string().min(1).max(4096),revision:z.string().regex(/^[a-f0-9]{64}$/)}).optional()}) }), z.object({id:z.string(), method:z.literal('packages'), params:z.object({projects:z.array(z.string().max(4096)).max(32)})})])
for await (const line of createInterface({ input: process.stdin })) {
  let id = ''
  try {
    const request = input.parse(JSON.parse(line)); id = request.id
    const result = request.method === 'market-bundle' ? await inspectMarketSkill(request.params.item, request.params.choice) : request.method === 'packages' ? await discoverMcpPackages(request.params.projects) : request.method === 'manage' ? manageCapability(request.params) : request.method === 'scan' ? await scanCapabilities(request.params) : prepareMcpToggleText(request.params.text, request.params.path, request.params.mcpId, request.params.enabled)
    const output = JSON.stringify({ id, result })
    if (Buffer.byteLength(output) > (request.method === 'market-bundle' ? 14 : 4) * 1024 * 1024) throw new Error('limit')
    process.stdout.write(output + '\n')
  } catch (cause) { process.stdout.write(JSON.stringify({ id, error: { message: cause instanceof TransferConflict ? cause.message : '配置读取或预览未完成；文件可能不兼容或超过限制。' } }) + '\n') }
}

function manageCapability(p: Record<string, any>) {
  if (p.action === 'skill-validate') { const metadata = skillMetadata(p.text); if (typeof metadata.name !== 'string' || !metadata.name.trim() || typeof metadata.description !== 'string' || !metadata.description.trim()) throw new Error('Skill needs name and description'); return { valid: true } }
  if (p.action === 'mcp-transfer') return transferMcp(p.source, p.sourceText, p.itemId, p.target, p.text, p.sync)
  if (p.action === 'mcp-edit') return editMcp(p.target, p.text, p.itemId)
  if (p.action === 'mcp-patch') { const m = p.mutation; return patchMcp(p.target, p.text, m.action, m.itemId, m.definition, m.enabled) }
  throw new Error('unknown')
}
