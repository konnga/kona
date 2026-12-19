import { z } from 'zod'
import type { Manager } from '../manager'

export interface RpcContext {
  manager: Manager
  privateInput: boolean
}

interface RouteEntry {
  schema: z.ZodTypeAny
  handler: (input: unknown, ctx: RpcContext) => unknown
}

export class RpcRouter {
  private readonly routes = new Map<string, RouteEntry>()

  add<M extends string, S extends z.ZodTypeAny>(
    method: M,
    schema: S,
    handler: (input: z.infer<S>, ctx: RpcContext) => unknown,
  ): this {
    if (this.routes.has(method)) {
      throw new Error(`Duplicate RPC method registered: ${method}`)
    }
    this.routes.set(method, {
      schema,
      handler: handler as (input: unknown, ctx: RpcContext) => unknown,
    })
    return this
  }

  has(method: string): boolean {
    return this.routes.has(method)
  }

  methods(): string[] {
    return [...this.routes.keys()]
  }

  dispatch(value: unknown, ctx: RpcContext): Promise<unknown> | unknown {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new z.ZodError([{ code: 'custom', path: [], message: 'Invalid request payload' }])
    }
    const method = (value as { method?: unknown }).method
    if (typeof method !== 'string') {
      throw new z.ZodError([{ code: 'custom', path: ['method'], message: 'Missing method' }])
    }
    const entry = this.routes.get(method)
    if (!entry) {
      throw new z.ZodError([{ code: 'custom', path: ['method'], message: `Unknown method: ${method}` }])
    }
    const parsed = entry.schema.parse(value)
    return entry.handler(parsed, ctx)
  }
}

export const short = z.string().min(1).max(500)
export const hash64 = z.string().regex(/^[a-f0-9]{64}$/)
export const cols = z.number().int().min(20).max(300)
export const rows = z.number().int().min(5).max(120)
export const commitId = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)
export const presetReference = z.object({ id: z.string().uuid(), revision: z.number().int().positive() }).strict()
export const presetSelection = z.object({ role: presetReference.nullable(), template: presetReference.nullable() }).strict()
export const presetDefaults = { agentId: short, model: z.string().max(4096), historyMode: z.enum(['native', 'local']) }
export const codeReviewSchema = z.object({
  id: z.string().uuid(),
  path: z.string().min(1).max(4096).refine(path => !path.includes('\0') && !/^[a-z]:/i.test(path) && path.split('/').every(part => part && part !== '.' && part !== '..' && part.toLowerCase() !== '.git')),
  side: z.enum(['old', 'new']),
  start: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  end: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  code: z.string().max(12000),
  offset: z.number().int().nonnegative().max(200000),
}).strict().refine(note => note.end >= note.start && note.end - note.start < 200)
