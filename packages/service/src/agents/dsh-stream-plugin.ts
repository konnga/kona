// Observes native transient frames without modifying sessions, streams, or permissions.
// Only numeric estimates cross the private stdio connection.
export const DSH_STREAM_PLUGIN = String.raw`
export const name = 'kona-stream-metrics'
export const inject = ['agents']
export function apply(ctx) {
  const attempts = new Map()
  function send(sessionId, frame, phase, progress) {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', method: 'kona/output-progress',
      params: { sessionId, attemptId: frame.attemptId, revision: frame.revision, phase, ...(progress ? { progress } : {}) },
    }) + '\n')
  }
  ctx.on('agent/assistant-stream', ({ agent, frame }) => {
    const header = agent?.session?.header
    if (!header || ['subagent', 'side'].includes(header.origin)) return
    const id = header.id
    if (frame.type === 'start') {
      attempts.set(id, { id: frame.attemptId, units: 0, first: null, sentAt: 0 })
      send(id, frame, 'start')
      return
    }
    const current = attempts.get(id)
    if (!current || current.id !== frame.attemptId) return
    if (frame.type === 'end') { attempts.delete(id); send(id, frame, 'end'); return }
    const chunk = frame.chunk
    const text = ['text-delta', 'reasoning-delta'].includes(chunk?.type) ? chunk.text
      : chunk?.type === 'tool-call-delta' ? (chunk.name ?? '') + (chunk.argumentsDelta ?? '') : ''
    if (typeof text !== 'string' || !text.length) return
    current.first ??= frame.time
    for (const character of text) current.units += character.codePointAt(0) <= 0x7f ? 1 : 4
    if (frame.time - current.sentAt < 200) return
    current.sentAt = frame.time
    send(id, frame, 'progress', { output: Math.ceil(current.units / 4), startedAt: current.first, updatedAt: frame.time })
  })
  ctx.on('dispose', () => attempts.clear())
}
`
