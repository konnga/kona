import { t } from '@kona/shared/i18n'
import { isDeepStrictEqual } from 'node:util'
import {
  defaultMcpProfiles,
  normalizeNativeMcpServer,
  projectMcpDefinition,
  validateMcpDefinition,
  type McpConfigObject,
  type McpServerDefinition,
} from './skillbuddy'
import type { CapabilityTarget } from '@kona/shared/capability-management'
import { codecFor, nativeMcpName, verifyServerPatch } from './capability-patch'

export class TransferConflict extends Error {}

function record(value: unknown): value is McpConfigObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function profile(target: CapabilityTarget) {
  const result = defaultMcpProfiles().find(
    (item) =>
      item.agent === target.platform && item.surface === target.surface && item.schema === target.schema,
  )
  if (!result) throw new TransferConflict(t('找不到对应的平台格式'))
  return result
}
const endpoint = (def: McpServerDefinition) =>
  def.transport.kind === 'stdio'
    ? ['stdio', def.transport.command, ...def.transport.args, def.transport.cwd ?? '']
    : [def.transport.kind, def.transport.url]
const configurationFields = new Set([
  'type',
  'command',
  'args',
  'cwd',
  'env',
  'environment',
  'env_vars',
  'url',
  'httpUrl',
  'serverUrl',
  'headers',
  'http_headers',
  'env_http_headers',
])
const credentialMaps = ['env', 'environment', 'headers', 'http_headers'] as const
function localValues(server: McpConfigObject, key: (typeof credentialMaps)[number]) {
  const map = server[key]
  if (!record(map)) return []
  return Object.entries(map).filter(
    ([, value]) =>
      key === 'http_headers' ||
      typeof value !== 'string' ||
      !/^(?:\$\{[A-Za-z_][A-Za-z0-9_]*\}|\{env:[A-Za-z_][A-Za-z0-9_]*\})$/.test(value),
  )
}

/** Only the backend sees native configuration values. Copy portable fields; preserve destination-only settings. */
export function transferMcp(
  source: CapabilityTarget,
  sourceText: string,
  itemId: string,
  destination: CapabilityTarget,
  destText: string,
  sync: boolean,
) {
  const name = nativeMcpName(source, sourceText, itemId)
  if (!name || ['__proto__', 'prototype', 'constructor'].includes(name))
    throw new TransferConflict(t('找不到可复制的 MCP'))
  const codec = codecFor(destination),
    servers = codec.readServers(destText, destination.nodePath)
  const raw = codecFor(source).readServers(sourceText, source.nodePath)[name]
  const old = Object.hasOwn(servers, name) ? servers[name] : undefined
  if (!record(raw) || (old !== undefined && !record(old))) throw new TransferConflict(t('MCP 配置无效'))
  if (old && !sync) return { text: destText, name, summary: t('目标已安装') }
  const src = normalizeNativeMcpServer(name, raw, profile(source).schema)
  const destProfile = profile(destination)
  const previous = old && normalizeNativeMcpServer(name, old, destProfile.schema)
  const def = src.definition
  const fields =
    def.transport.kind === 'stdio'
      ? ['command', 'args', 'cwd', 'env', 'environment', 'env_vars']
      : ['url', 'httpUrl', 'serverUrl', 'headers', 'http_headers', 'env_http_headers']
  const transferFields = new Set(['type', 'enabled', 'disabled', ...fields])
  if (Object.keys(raw).some((key) => !transferFields.has(key)) || def.metadata?.nonExportableFields) {
    throw new TransferConflict(t('源配置含专属选项或内嵌凭据，请手动添加'))
  }
  const portable = projectMcpDefinition(
    def,
    { agent: destProfile.agent, surface: destProfile.surface, scope: destination.scope },
    destProfile,
  )
  if (!portable.nativeValue || portable.blockers.length)
    throw new TransferConflict(t('目标不支持此连接方式或变量引用'))
  const native = { ...portable.nativeValue }
  const sameEndpoint = previous && isDeepStrictEqual(endpoint(previous.definition), endpoint(def))
  if (
    old &&
    !sameEndpoint &&
    (credentialMaps.some((key) => localValues(old, key).length > 0) ||
      Object.keys(old).some((k) => !configurationFields.has(k) && k !== 'enabled' && k !== 'disabled'))
  ) {
    throw new TransferConflict(t('目标含本地凭据或专属选项，不能随启动命令或地址一起替换'))
  }
  if (previous?.definition.metadata?.nonExportableFields)
    throw new TransferConflict(t('目标含内嵌凭据，请在编辑表单中核对'))
  if (old) {
    // Keep unrelated knobs (including OAuth and tool restrictions) at their original destination.
    for (const [key, value] of Object.entries(old))
      if (!configurationFields.has(key)) {
        Object.defineProperty(native, key, { value, enumerable: true, configurable: true, writable: true })
      }
    // Native literals never move to another installation. A local value wins over the portable reference.
    for (const map of credentialMaps) {
      const literals = localValues(old, map)
      if (!literals.length) continue
      const retained = Object.fromEntries(literals)
      const normalizedKey = (key: string) =>
        map === 'headers' || map === 'http_headers' ? key.toLowerCase() : key
      const localKeys = new Set(literals.map(([key]) => normalizedKey(key)))
      const projected = record(native[map]) ? Object.entries(native[map]) : []
      native[map] = Object.fromEntries([
        ...projected.filter(([key]) => !localKeys.has(normalizedKey(key))),
        ...literals,
      ])
      if (map === 'env' && Array.isArray(native.env_vars))
        native.env_vars = native.env_vars.filter(
          (key) => typeof key !== 'string' || !Object.hasOwn(retained, key),
        )
      if (map === 'http_headers' && record(native.env_http_headers)) {
        const preserved = new Set(Object.keys(retained).map((k) => k.toLowerCase()))
        native.env_http_headers = Object.fromEntries(
          Object.entries(native.env_http_headers).filter(([key]) => !preserved.has(key.toLowerCase())),
        )
      }
    }
  } else if (src.enabled === false) {
    if (!destination.toggle) throw new TransferConflict(t('此目标无法保留停用状态'))
    native.enabled = false
  }
  validateMcpDefinition(def, { source: 'scan' })
  const round = normalizeNativeMcpServer(name, native, destProfile.schema)
  if (!isDeepStrictEqual(endpoint(round.definition), endpoint(def)))
    throw new TransferConflict(t('目标格式无法完整保留命令或地址'))
  if (previous && previous.enabled !== round.enabled) throw new TransferConflict(t('目标启停状态无法保留'))
  const text = isDeepStrictEqual(native, old)
    ? destText
    : codec.upsertServer(destText, destination.nodePath, name, native)
  verifyServerPatch(destination, codec.parse(destText), name, native, text)
  const envNote = portable.warnings.length ? t('；源私密值按目标平台转为环境变量引用') : ''
  return { text, name, summary: (old ? t('同步定义，保留目标启停状态') : t('安装 MCP')) + envNote }
}
