import { z } from 'zod'

const id = z.string().min(1).max(500)
const revision = z.string().regex(/^[a-f0-9]{64}$/)

export const imageLocationSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('native'),
    projectId: id,
    agentId: z.enum(['codex', 'claude']),
    nativeId: z.string().min(1).max(4096),
    sessionId: id.optional(),
    turnId: id,
    itemId: id,
    index: z.number().int().min(0).max(19),
    revision,
  }),
  z.strictObject({ kind: z.literal('attachment'), sessionId: id, attachmentId: id, revision }),
  z.strictObject({ kind: z.literal('workspace'), sessionId: id, path: z.string().min(1).max(4096), revision }),
  z.strictObject({ kind: z.literal('linked'), sessionId: id, itemId: id, href: z.string().min(1).max(4096), revision }),
])
