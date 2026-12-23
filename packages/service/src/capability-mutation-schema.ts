import { t } from '@kona/shared/i18n'
import { z } from 'zod'
import { SKILL_IMPORT_LIMITS } from '@kona/shared/capability-management'
const hash = z.string().regex(/^[a-f0-9]{64}$/)
const clean = (max: number) => z.string().max(max).refine(value => !/[\x00-\x08\x0b-\x1f\x7f]/.test(value))
export const skillImportSchema = z.array(z.object({
  name: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,79}$/), text: z.string().max(512*1024),
  files:z.array(z.object({path:z.string().max(1024),data:z.string().max(12*1024*1024)}).strict()).max(SKILL_IMPORT_LIMITS.filesPerSkill - 1),
}).strict()).min(1).max(32).refine(drafts => {
  let total = 0
  for (const draft of drafts) {
    total += Buffer.byteLength(draft.text)
    for (const file of draft.files) total += Buffer.byteLength(file.data, 'base64')
    if (total > SKILL_IMPORT_LIMITS.bytes) return false
  }
  return true
}, t('一次最多导入 8 MiB，请分批选择。'))
export const capabilityBatchSchema = z.object({
  kind: z.enum(['skill','mcp']),
  action: z.enum(['copy','sync','enable','disable','remove']),
  sources: z.array(z.object({ contextId: z.string().min(1).max(500), revision: hash, itemId: hash }).strict()).min(1).max(64),
  targetIds: z.array(hash).max(16),
}).strict().refine(input => input.action === 'copy' || input.action === 'sync'
  ? input.targetIds.length > 0 && input.targetIds.length * input.sources.length <= 64
  : input.targetIds.length === 0)
export const capabilityMutationSchema = z.discriminatedUnion('kind', [
 z.object({ kind: z.literal('mcp'), action: z.enum(['create','edit','remove','toggle']), targetId: hash, itemId: hash.nullable(), enabled: z.boolean().optional(), definition: z.object({ name: clean(128).min(1), transport: z.enum(['stdio','streamable-http','sse','websocket']), cwd: clean(4096).optional(), command: clean(4096), args: z.array(clean(4096)).max(100), url: clean(4096), references: z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]{0,99}$/), z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,99}$/)).refine(value => Object.keys(value).length <= 50), enabled: z.boolean(), preserveCredentials: z.boolean() }).optional() }),
 z.object({ kind: z.literal('skill'), action: z.enum(['create','edit','remove','toggle']), targetId: hash, itemId: hash.nullable(), name: clean(255), text: z.string().max(512*1024).optional(), enabled: z.boolean().optional(), files: z.array(z.object({ path: z.string().max(1024), data: z.string().max(12*1024*1024) })).max(SKILL_IMPORT_LIMITS.filesPerSkill - 1).optional() })
])
