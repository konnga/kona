import { homedir } from 'node:os'
import { join } from 'node:path'
import { resolvePlatformOsPath, type PlatformDef } from '../platforms'
import type { AgentAdapter, AgentId, InstallScope } from '../types'
import { exists } from './shared'

/** Resolve a `~/`-prefixed path against a home directory. */
export function expandPlatformPath(path: string, homeDir: string): string {
  return path.startsWith('~/') ? join(homeDir, path.slice(2)) : path
}

/**
 * Adapter driven by a PlatformDef for resolving on-disk skill directories
 * and detecting local installations.
 */
export class PlatformAdapter implements AgentAdapter {
  readonly agent: AgentId
  readonly displayName: string
  readonly supportsToggle: boolean = true

  constructor(
    readonly def: PlatformDef,
    private readonly homeDir: string = homedir(),
    private readonly os: NodeJS.Platform = process.platform,
  ) {
    this.agent = def.id
    this.displayName = def.displayName
  }

  skillsDir(scope: InstallScope, projectRoot?: string): string | null {
    if (scope === 'user') {
      const dir = resolvePlatformOsPath(
        this.def.userSkillsDir,
        this.def.userSkillsDirByOs,
        this.os,
      )
      return dir ? expandPlatformPath(dir, this.homeDir) : null
    }
    return this.def.projectSkillsDir && projectRoot
      ? join(projectRoot, this.def.projectSkillsDir)
      : null
  }

  async detect(): Promise<boolean> {
    if (this.agent === 'codex' && process.env.CODEX_HOME) {
      return exists(process.env.CODEX_HOME)
    }
    const detectPath = resolvePlatformOsPath(
      this.def.detectPath,
      this.def.detectPathByOs,
      this.os,
    )
    return exists(expandPlatformPath(detectPath, this.homeDir))
  }
}
