import { z } from 'zod'
const hash = z.string().regex(/^[a-f0-9]{64}$/)
const clean = (max: number) => z.string().max(max).refine(value => !/[\x00-\x08\x0b-\x1f\x7f]/.test(value))
export const capabilityMutationSchema = z.discriminatedUnion('kind', [
 z.object({ kind: z.literal('mcp'), action: z.enum(['create','edit','remove','toggle']), targetId: hash, itemId: hash.nullable(), enabled: z.boolean().optional(), definition: z.object({ name: clean(128).min(1), transport: z.enum(['stdio','streamable-http','sse']), command: clean(4096), args: z.array(clean(4096)).max(100), url: clean(4096), references: z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]{0,99}$/), z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,99}$/)).refine(value => Object.keys(value).length <= 50), enabled: z.boolean(), preserveCredentials: z.boolean() }).optional() }),
 z.object({ kind: z.literal('skill'), action: z.enum(['create','edit','remove','toggle']), targetId: hash, itemId: hash.nullable(), name: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,79}$/), text: z.string().max(512*1024).optional(), enabled: z.boolean().optional(), files: z.array(z.object({ path: z.string().max(1024), data: z.string().max(12*1024*1024) })).max(128).optional() })
])
