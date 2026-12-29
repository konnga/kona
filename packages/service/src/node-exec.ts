import { existsSync } from 'node:fs'
import { macElectronHelperPath } from '@kona/shared/runtime'

/** Prefer the LSUIElement Helper binary on macOS so ELECTRON_RUN_AS_NODE subprocesses never register as Foreground Dock apps. */
export function nodeExecPath(
  execPath = process.execPath,
  exists: (path: string) => boolean = existsSync,
  platform: NodeJS.Platform = process.platform,
  electron = Boolean(process.versions.electron),
): string {
  if (platform === 'darwin' && electron) {
    const helper = macElectronHelperPath(execPath)
    if (helper && exists(helper)) return helper
  }
  return execPath
}
