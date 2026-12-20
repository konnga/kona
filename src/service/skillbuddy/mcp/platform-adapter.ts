import { promises as fs } from 'node:fs'
import { join, resolve } from 'node:path'
import type { AgentId } from '../types'
import { defaultMcpHome, sourceIdentity, type McpPlatformProfile, type McpSourceTemplate } from './catalog'
import { stableMcpId } from './normalize'
import type { McpConfigSource, McpPlatformCapabilities } from '../../../shared/skillbuddy/mcp-types'

async function exists(path: string): Promise<boolean> {
  try {
    await fs.access(path)
    return true
  } catch {
    return false
  }
}

async function expandTemplate(template: McpSourceTemplate): Promise<string[]> {
  const relativePath = template.perSubdirectory
  if (!relativePath) return [template.path]
  let entries
  try {
    entries = await fs.readdir(template.path, { withFileTypes: true })
  } catch {
    return []
  }
  return entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => join(template.path, entry.name, relativePath))
    .sort()
}

/** 根据平台 profile 展开与定位 MCP 配置文件来源。 */
export class PlatformMcpAdapter {
  readonly profile: McpPlatformProfile
  readonly agent: AgentId
  readonly surface: string
  readonly displayName: string
  readonly capabilities: McpPlatformCapabilities
  readonly #homeDir: string

  constructor(profile: McpPlatformProfile, homeDir: string = defaultMcpHome()) {
    this.profile = profile
    this.agent = profile.agent
    this.surface = profile.surface
    this.displayName = profile.displayName
    this.capabilities = profile.capabilities
    this.#homeDir = resolve(homeDir)
  }

  async configSources(projectRoots: string[] = []): Promise<McpConfigSource[]> {
    const templates = this.profile.sourceTemplates(this.#homeDir, projectRoots)
    const seen = new Set<string>()
    const entries: { template: McpSourceTemplate; source: McpConfigSource }[] = []
    for (const template of templates) {
      for (const path of await expandTemplate(template)) {
        const sourceWithoutId: Omit<McpConfigSource, 'id'> = {
          agent: this.agent,
          surface: this.surface,
          scope: template.scope,
          ...(template.projectRoot !== undefined ? { projectRoot: template.projectRoot } : {}),
          configPath: resolve(path),
          format: template.format,
          nodePath: [...template.nodePath],
          origin: template.origin,
          readOnly: template.readOnly ?? false,
          exists: await exists(path),
        }
        const identity = sourceIdentity(sourceWithoutId)
        if (seen.has(identity)) continue
        seen.add(identity)
        entries.push({ template, source: { ...sourceWithoutId, id: stableMcpId(identity) } })
      }
    }
    const fallbackChoices = new Map<string, McpConfigSource>()
    for (const { template, source } of entries) {
      if (!template.fallbackGroup) continue
      const current = fallbackChoices.get(template.fallbackGroup)
      if (!current || (!current.exists && source.exists)) {
        fallbackChoices.set(template.fallbackGroup, source)
      }
    }
    const fallbackIds = new Set([...fallbackChoices.values()].map((source) => source.id))
    return entries
      .filter(({ template, source }) => !template.fallbackGroup || fallbackIds.has(source.id))
      .map(({ source }) => source)
  }
}
