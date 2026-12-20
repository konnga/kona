/** Built-in agent platforms (rows in BUILTIN_PLATFORMS). */
export type BuiltinAgentId =
  | 'google-antigravity'
  | 'claude-code'
  | 'codex'
  | 'copilot'
  | 'cursor'
  | 'gemini-cli'
  | 'qwen-code'
  | 'opencode'
  | 'pi'
  | 'omp'
  | 'trae'
  | 'trae-cn'
  | 'codebuddy'
  | 'workbuddy'
  | 'workbuddy-ai'
  | 'doubao'
  | 'kimi'
  | 'zcode'
  | 'wps-lingxi'
  | 'deepseek-harness'

/** An agent platform id: a built-in id (with autocomplete) or any custom string. */
export type AgentId = BuiltinAgentId | (string & {})

/** Where a skill can be installed for a given agent. */
export type InstallScope = 'user' | 'project'

/** How a discovered skill is managed on disk. */
export type SkillOrigin = InstallScope | 'shared' | 'legacy' | 'admin' | 'system' | 'plugin'

/** Additional, non-managed skill root exposed by an agent runtime. */
export interface SupplementalSkillRoot {
  scope: InstallScope
  path: string
  projectRoot?: string | undefined
  origin: SkillOrigin
  readOnly: boolean
  /** Whether the platform rebuilds this root's links itself, so they must not be moved. */
  runtimeProjection?: boolean | undefined
}

/** A discovered Skill root, including read-only supplemental platform roots. */
export interface SkillRoot extends SupplementalSkillRoot {
  agent: AgentId
  /** Whether Kona can safely toggle discovered installations from this root. */
  canToggle?: boolean | undefined
}

/** Adapter for one agent platform and its on-disk Skill directory conventions. */
export interface AgentAdapter {
  readonly agent: AgentId
  readonly displayName: string
  /** Whether the adapter supports file-based enable/disable flow. */
  readonly supportsToggle?: boolean | undefined
  /** Additional read-only or derived roots owned by the platform. */
  supplementalRoots?: ((projectRoots?: string[]) => SkillRoot[] | Promise<SkillRoot[]>) | undefined
  /** Directory that holds skills for the given scope; null if unsupported. */
  skillsDir(scope: InstallScope, projectRoot?: string): string | null
  /** Whether this agent appears to be present on this machine. */
  detect(): Promise<boolean>
}
