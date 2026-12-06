import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { tomlMcpConfigCodec, type McpConfigObject } from '@skillbuddy/core'
const sha = (text: string) => createHash('sha256').update(text).digest('hex')
/** Pure preparation on captured text; no paths are read and no commands run. */
export function prepareMcpToggleText(text: string, path: string, id: string, enabled: boolean) {
  const beforeRoot = tomlMcpConfigCodec.parse(text), servers = tomlMcpConfigCodec.readServers(text, ['mcp_servers'])
  const name = Object.keys(servers).find(name => sha(`${path}\0mcp_servers\0${name}`) === id)
  if (!name || name.length > 200 || /[\x00-\x1f\x7f]/.test(name)) throw new Error('Unsupported name')
  const server = servers[name]
  if (!server || typeof server !== 'object' || Array.isArray(server) || 'disabled' in server || ('enabled' in server && typeof server.enabled !== 'boolean')) throw new Error('Unsupported entry')
  const before = typeof server.enabled === 'boolean' ? server.enabled : null
  if ((before ?? true) === enabled) throw new Error('No state change')
  const afterText = tomlMcpConfigCodec.upsertServer(text, ['mcp_servers'], name, { ...server, enabled })
  const afterRoot = tomlMcpConfigCodec.parse(afterText)
  const expected = structuredClone(beforeRoot)
  ;((expected.mcp_servers as McpConfigObject)[name] as McpConfigObject).enabled = enabled
  if (!isDeepStrictEqual(afterRoot, expected) || Buffer.byteLength(afterText) > 1024 * 1024) throw new Error('Unexpected config change')
  return { name, before, after: enabled, afterText }
}
