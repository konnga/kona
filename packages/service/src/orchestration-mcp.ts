import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import type { ServiceDescriptor } from '@kona/shared/protocol'

const home = process.env.KONA_HOME
const sessionId = process.env.KONA_SESSION_ID ?? ''

function loadDescriptor(): ServiceDescriptor {
  if (!home) throw new Error('KONA_HOME environment variable is required.')
  const raw = readFileSync(join(home, 'service.json'), 'utf8')
  return JSON.parse(raw) as ServiceDescriptor
}

async function rpc(payload: Record<string, unknown>): Promise<unknown> {
  const descriptor = loadDescriptor()
  const response = await fetch(`http://127.0.0.1:${descriptor.port}/rpc`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${descriptor.token}`,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30_000),
  })
  const data = await response.json() as { result?: unknown; error?: string }
  if (!response.ok || data.error) throw new Error(data.error || `HTTP ${response.status}`)
  return data.result
}

const TOOLS = [
  {
    name: 'kona_list_agents',
    description: 'List installed and ready agents available in Kona for multi-agent delegation.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'kona_dispatch_worker',
    description: 'Dispatch a child worker agent (read-only analysis or isolated Git worktree development). Use deliveryMode="silent" when the parent does not need an automatic wake-up, and keep contextMode="compact" by default to save tokens.',
    inputSchema: {
      type: 'object',
      required: ['agentId', 'title', 'goal', 'mode'],
      properties: {
        parentSessionId: { type: 'string', description: 'Optional caller session ID (defaults to KONA_SESSION_ID).' },
        agentId: { type: 'string', description: 'Target agent ID (e.g. codex, claude, pi, dsh, zcode, antigravity).' },
        title: { type: 'string', description: 'Short worker task title.' },
        goal: { type: 'string', description: 'Concrete task specification and acceptance expectations.' },
        mode: { type: 'string', enum: ['readonly', 'worktree'], description: 'readonly for parallel analysis/review; worktree for isolated code edits.' },
        model: { type: 'string', description: 'Optional model override.' },
        deliveryMode: { type: 'string', enum: ['auto', 'silent'], description: 'Optional delivery mode: auto wakes parent with batched summary; silent keeps result in collaboration bar without replaying parent context.' },
        contextMode: { type: 'string', enum: ['compact', 'full'], description: 'Optional workspace context injection mode (default compact).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'kona_worker_status',
    description: 'List active and completed child workers spawned by the current session.',
    inputSchema: {
      type: 'object',
      properties: {
        parentSessionId: { type: 'string', description: 'Optional caller session ID (defaults to KONA_SESSION_ID).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'kona_ask_caller',
    description: 'Ask the parent agent or user a clarifying business question from inside a child worker session.',
    inputSchema: {
      type: 'object',
      required: ['question'],
      properties: {
        childSessionId: { type: 'string', description: 'Optional worker session ID (defaults to KONA_SESSION_ID).' },
        question: { type: 'string', description: 'The clarifying question.' },
        options: { type: 'array', items: { type: 'string' }, maxItems: 6, description: 'Optional concise choices.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'kona_reply_worker',
    description: 'Reply to an open clarifying question from a child worker and resume its execution.',
    inputSchema: {
      type: 'object',
      required: ['workerId', 'questionId', 'answer'],
      properties: {
        workerId: { type: 'string' },
        questionId: { type: 'string' },
        answer: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
]

function reply(id: unknown, result: unknown) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n')
}

function fail(id: unknown, code: number, message: string) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n')
}

async function handleToolCall(name: string, args: Record<string, unknown>): Promise<unknown> {
  if (name === 'kona_list_agents') {
    const snap = await rpc({ method: 'snapshot' }) as { agents: { id: string; name: string; installed: boolean; supported: boolean; version: string | null }[] }
    return snap.agents.filter(a => a.supported && a.installed).map(a => ({ id: a.id, name: a.name, version: a.version }))
  }
  if (name === 'kona_dispatch_worker') {
    const parent = String(args.parentSessionId ?? sessionId).trim()
    if (!parent) throw new Error('parentSessionId is required (set KONA_SESSION_ID or pass parentSessionId).')
    return rpc({
      method: 'orchestration.dispatch',
      input: {
        parentSessionId: parent,
        agentId: String(args.agentId ?? ''),
        title: String(args.title ?? ''),
        goal: String(args.goal ?? ''),
        mode: args.mode === 'worktree' ? 'worktree' : 'readonly',
        ...(typeof args.model === 'string' && args.model.trim() ? { model: args.model.trim() } : {}),
        ...(args.deliveryMode === 'auto' || args.deliveryMode === 'silent' ? { deliveryMode: args.deliveryMode } : {}),
        ...(args.contextMode === 'compact' || args.contextMode === 'full' ? { contextMode: args.contextMode } : {}),
      },
    })
  }
  if (name === 'kona_worker_status') {
    const parent = String(args.parentSessionId ?? sessionId).trim()
    return rpc({ method: 'orchestration.workers', ...(parent ? { parentSessionId: parent } : {}) })
  }
  if (name === 'kona_ask_caller') {
    const child = String(args.childSessionId ?? sessionId).trim()
    if (!child) throw new Error('childSessionId is required (set KONA_SESSION_ID or pass childSessionId).')
    return rpc({
      method: 'orchestration.ask-caller',
      childSessionId: child,
      question: String(args.question ?? ''),
      ...(Array.isArray(args.options) ? { options: args.options.map(String) } : {}),
    })
  }
  if (name === 'kona_reply_worker') {
    return rpc({
      method: 'orchestration.reply-question',
      workerId: String(args.workerId ?? ''),
      questionId: String(args.questionId ?? ''),
      answer: String(args.answer ?? ''),
      by: 'caller',
    })
  }
  throw new Error(`Unknown tool: ${name}`)
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', line => {
  const trimmed = line.trim()
  if (!trimmed) return
  void (async () => {
    let msg: { id?: unknown; method?: string; params?: Record<string, unknown> }
    try { msg = JSON.parse(trimmed) } catch { return }
    const id = msg.id
    try {
      if (msg.method === 'initialize') {
        reply(id, {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'kona-orchestration', version: '1.0.0' },
        })
      } else if (msg.method === 'notifications/initialized') {
        // Notification, no reply.
      } else if (msg.method === 'tools/list') {
        reply(id, { tools: TOOLS })
      } else if (msg.method === 'tools/call') {
        const params = msg.params ?? {}
        const result = await handleToolCall(String(params.name ?? ''), (params.arguments as Record<string, unknown>) ?? {})
        reply(id, { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] })
      } else if (id !== undefined) {
        fail(id, -32601, `Method not found: ${msg.method}`)
      }
    } catch (error) {
      if (id !== undefined) {
        if (msg.method === 'tools/call') {
          reply(id, { isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }] })
        } else {
          fail(id, -32000, error instanceof Error ? error.message : String(error))
        }
      }
    }
  })()
})
