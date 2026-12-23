import { t } from '@kona/shared/i18n'
import { isDeepStrictEqual } from 'node:util'
import { defaultMcpProfiles, jsonMcpConfigCodec, jsoncMcpConfigCodec, tomlMcpConfigCodec, normalizeNativeMcpServer, projectMcpDefinition, validateMcpDefinition, type McpConfigObject, type McpServerDefinition } from './skillbuddy'
import type { CapabilityTarget, McpDefinitionInput } from '@kona/shared/capability-management'
import { capabilityHash } from './capability-files'
export const codecFor = (target: CapabilityTarget) => target.format === 'toml' ? tomlMcpConfigCodec : target.format === 'jsonc' ? jsoncMcpConfigCodec : jsonMcpConfigCodec
export function nativeMcpName(target: CapabilityTarget, text: string, id: string) {
  return Object.keys(codecFor(target).readServers(text, target.nodePath)).find(name => capabilityHash(`${target.path}\0${target.nodePath.join('.')}\0${name}`) === id)
}
function definition(input: McpDefinitionInput): McpServerDefinition {
  const refs = Object.fromEntries(Object.entries(input.references).map(([key, name]) => [key, { kind: 'env' as const, name }]))
  return { name: input.name, requiredSecrets: Object.values(input.references), transport: input.transport === 'stdio' ? { kind: 'stdio', command: input.command, args: input.args, ...(input.cwd ? {cwd:input.cwd} : {}), env: refs } : { kind: input.transport, url: input.url, headers: refs } }
}
export function editMcp(target: CapabilityTarget, text: string, itemId: string) {
  const codec = codecFor(target), name = nativeMcpName(target, text, itemId), server = name ? codec.readServers(text, target.nodePath)[name] : null
  if (!name || !server || typeof server !== 'object' || Array.isArray(server)) throw new Error(t('MCP 条目不存在。'))
  const normalized = normalizeNativeMcpServer(name, server, target.schema as any), transport = normalized.definition.transport
  const protectedFields: string[] = []
  const references: Record<string, string> = {}
  for (const [key, value] of Object.entries(transport.kind === 'stdio' ? transport.env : transport.headers)) {
    if (value.kind === 'env') references[key] = value.name; else protectedFields.push(key)
  }
  const embedded = !!normalized.definition.metadata?.nonExportableFields
  if (embedded) protectedFields.push(t('命令参数或地址包含凭据，留空保留原值'))
  const mcp: McpDefinitionInput = { name, transport: transport.kind, command: '', args: [], url: '', references, enabled: normalized.enabled !== false, preserveCredentials: true }
  // Existing commands/URLs can contain secrets beyond heuristics. The editor
  // intentionally offers replacement inputs, never sends these values to UI.
  return { name, mcp, protectedFields, detail: t('命令、参数或地址留空保留；输入新值将替换。已存凭据由后台保留。') }
}
export function patchMcp(target: CapabilityTarget, text: string, action: 'create' | 'edit' | 'remove' | 'toggle', itemId: string | null, input?: McpDefinitionInput, enabled?: boolean) {
  const codec = codecFor(target), root = codec.parse(text), servers = codec.readServers(text, target.nodePath)
  const name = action === 'create' ? input?.name : itemId ? nativeMcpName(target, text, itemId) : null
  if (!name || name.length > 128 || /[\x00-\x1f\x7f]/.test(name) || ['__proto__','constructor','prototype'].includes(name)) throw new Error(t('MCP 名称无效。'))
  const old = servers[name]
  if (action === 'create' ? Object.hasOwn(servers, name) : !old || typeof old !== 'object' || Array.isArray(old)) throw new Error(t('MCP 条目已存在、缺失或无法编辑。'))
  let next = old as McpConfigObject | undefined, output: string
  if (action === 'remove') output = codec.removeServer(text, target.nodePath, name)
  else {
    if (action === 'toggle') { if (!target.toggle || typeof enabled !== 'boolean') throw new Error(t('此平台不支持原生启停。')); next = { ...next, enabled } }
    else {
      if (!input || input.name !== name) throw new Error(t('编辑不支持重命名，请新增后移除旧项。'))
      const profile = defaultMcpProfiles().find(profile => profile.agent === target.platform && profile.surface === target.surface)
      if (!profile || profile.capabilities.management !== 'read-write') throw new Error(t('来源只读。'))
      const original = old as McpConfigObject | undefined
      const replacing = action === 'create' || (input.transport === 'stdio' ? !!input.command.trim() : !!input.url.trim())
      if (!replacing && original) {
        const existing = normalizeNativeMcpServer(name, original, profile.schema).definition
        if (existing.transport.kind !== input.transport) throw new Error(t('切换传输方式时必须填写完整新地址或命令。'))
      }
      const d = definition({ ...input, command: replacing ? input.command : 'preserved', url: replacing ? input.url : input.transport === 'websocket' ? 'wss://preserved.invalid' : 'https://preserved.invalid' })
      validateMcpDefinition(d)
      const projected = projectMcpDefinition(d, { agent: profile.agent, surface: profile.surface, scope: target.scope }, profile)
      if (projected.blockers.length || !projected.nativeValue) throw new Error(t('此传输或环境引用不被平台支持。'))
      next = { ...original, ...projected.nativeValue }
      for (const key of ['env','env_vars','headers','http_headers','env_http_headers']) if (!Object.hasOwn(projected.nativeValue, key)) delete next[key]
      const oldTransport = original ? normalizeNativeMcpServer(name, original, profile.schema).definition.transport.kind : null
      if (oldTransport && oldTransport !== input.transport && input.preserveCredentials) throw new Error(t('切换传输方式前请取消保留原凭据，并明确新引用。'))
      if (input.transport === 'stdio') {
        for (const key of ['url','httpUrl','serverUrl','headers','http_headers','env_http_headers','bearer_token_env_var']) delete next[key]
        if (!replacing && original) { next.command = original.command!; if (original.args !== undefined) next.args = original.args }
      } else {
        for (const key of ['command','args','env','env_vars','cwd']) delete next[key]
        if (!replacing && original) for (const key of ['url','httpUrl','serverUrl']) if (original[key] !== undefined) next[key] = original[key]
      }
      const secretKeys = input.transport === 'stdio' ? ['env'] : target.schema === 'codex' ? ['http_headers','bearer_token_env_var'] : ['headers']
      for (const key of secretKeys) {
        if (input.preserveCredentials && original?.[key]) {
          const prior = original[key]
          if (typeof prior === 'object' && !Array.isArray(prior)) {
            const retained = Object.fromEntries(Object.entries(prior).filter(([, value]) => typeof value !== 'string' || !/^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(value)))
            next[key] = { ...retained, ...(typeof next[key] === 'object' && !Array.isArray(next[key]) ? next[key] as McpConfigObject : {}) }
          } else next[key] = prior
        } else if (!Object.hasOwn(projected.nativeValue, key)) delete next[key]
      }
      if (target.toggle) next.enabled = input.enabled
    }
    output = codec.upsertServer(text, target.nodePath, name, next!)
  }
  // Verify the entire document except the selected server, including unknown fields.
  verifyServerPatch(target, root, name, action === 'remove' ? null : next!, output)
  return { text: output, name, summary: [action === 'remove' ? t('移除选定 MCP；其他条目保持。') : action === 'toggle' ? t('配置{0}。', { 0: enabled ? t('启用') : t('停用') }) : t('{0} {1} MCP，环境引用：{2}。', { 0: action === 'create' ? t('新增') : t('编辑'), 1: input!.transport, 2: Object.values(input!.references).join('、') || t('无') }), t('原始配置仅在后台保存，应用前创建恢复副本。')] }
}
export function verifyServerPatch(target: CapabilityTarget, root: McpConfigObject, name: string, value: McpConfigObject | null, output: string) {
  const expected = structuredClone(root); let node: McpConfigObject = expected
  for (const key of target.nodePath) { if (!node[key]) node[key] = {}; node = node[key] as McpConfigObject }
  if (value === null) delete node[name]; else node[name] = value
  if (!isDeepStrictEqual(codecFor(target).parse(output), expected) || Buffer.byteLength(output) > 2 * 1024 * 1024) throw new Error(t('配置编辑影响了非目标字段或超出限制。'))
}
