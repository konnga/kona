import { t } from '../shared/i18n'
import { scanMcpPackages } from '../../../../konnga/skill-buddy/apps/desktop/src/main/mcp/packages/scanner'
import {
  parseMcpSoCards,
  parseMcpSoConfigs,
} from '../../../../konnga/skill-buddy/apps/desktop/src/main/ipc/mcp-market-parser'
import type { McpMarketCandidate, McpMarketItem } from '../shared/capability-market'

export async function discoverMcpPackages(projectRoots: string[]) {
  const result = await scanMcpPackages({ projectRoots, signal: AbortSignal.timeout(18_000) })
  const candidates: McpMarketCandidate[] = result.candidates.flatMap((hit) => {
    const transport = hit.definition.transport
    if (transport.kind !== 'stdio') return []
    const origin = { global: t('全局 npm'), npx: t('npx 缓存'), project: t('项目依赖') }[hit.source]
    return [
      {
        input: {
          name: hit.definition.name,
          transport: 'stdio',
          command: transport.command,
          args: transport.args,
          ...(transport.cwd ? { cwd: transport.cwd } : {}),
          url: '',
          references: {},
          enabled: true,
          preserveCredentials: true,
        },
        label: hit.packageName + '@' + hit.version + ' · ' + hit.executable,
        description: origin + ' · ' + hit.location,
        requiredSecrets: [],
      },
    ]
  })
  const messages = {
    'npm-unavailable': t('未找到 npm，已检查可用缓存。'),
    'npm-query-failed': t('未能读取部分 npm 目录。'),
    'read-failed': t('部分包无法读取。'),
    'invalid-manifest': t('部分 package.json 无效。'),
    'file-too-large': t('部分包清单超过读取上限。'),
  }
  return {
    candidates,
    issues: [...new Set(result.issues.map((issue) => messages[issue.code]))],
    limited: result.limited,
  }
}

export function parseDirectoryPage(html: string): McpMarketItem[] {
  return parseMcpSoCards(html)
    .filter((item) => /^[\w.~-]+$/.test(item.slug) && item.slug !== '.' && item.slug !== '..')
    .slice(0, 240)
    .map((item) => ({
      key: 'mcpso:' + item.slug,
      source: 'mcpso',
      id: item.slug,
      name: item.name.slice(0, 200),
      description: item.description.slice(0, 1500),
      publisher: item.author.slice(0, 200),
      tags: item.category ? [item.category.slice(0, 160)] : [],
    }))
}
export { parseMcpSoConfigs }
