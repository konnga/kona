import type { McpDefinitionInput, SkillFileInput } from './capability-management'

export type SkillMarketSource = 'skills-sh' | 'skillhub' | 'github'
export interface SkillMarketItem {
  key: string
  source: SkillMarketSource
  id: string
  name: string
  description: string
  repository: string
  installs: number
  stars: number | null
  slug?: string | undefined
  namespace?: string | undefined
}
export interface SkillMarketPage {
  items: SkillMarketItem[]
  total: number
  page: number
}
export interface SkillMarketBundle {
  name: string
  text: string
  files: SkillFileInput[]
}
export interface SkillMarketChoice {
  path: string
  revision: string
}
export interface SkillMarketInspection {
  revision: string
  selected: string
  variants: { path: string; label: string }[]
  bundle: SkillMarketBundle | null
  issue: string | null
}
export interface SkillMarketBridge {
  searchSkillMarket(source: SkillMarketSource, query: string, page: number): Promise<SkillMarketPage>
  inspectMarketSkill(item: SkillMarketItem, choice?: SkillMarketChoice): Promise<SkillMarketInspection>
}
export type McpMarketSource = 'modelscope' | 'mcpso'
export interface McpMarketItem {
  source?: McpMarketSource | undefined
  key: string
  id: string
  name: string
  description: string
  publisher: string
  tags: string[]
}
export interface McpMarketCandidate {
  input: McpDefinitionInput
  label: string
  description: string
  requiredSecrets: string[]
}
export interface McpPackageResult {
  candidates: McpMarketCandidate[]
  issues: string[]
  limited: boolean
}
export interface McpMarketBridge {
  discoverLocalMcpPackages(): Promise<McpPackageResult>
  searchMcpMarket(
    query: string,
    page: number,
    source?: McpMarketSource,
  ): Promise<{ items: McpMarketItem[]; total: number; page: number }>
  fetchMcpMarketCandidates(item: McpMarketItem): Promise<McpMarketCandidate[]>
}
