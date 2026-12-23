import { execFile, spawn } from 'node:child_process'
import { constants as fsConstants } from 'node:fs'
import { access, chmod, mkdir, mkdtemp, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

function runCommand(file: string, args: readonly string[], timeoutMs = 120_000): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(file, [...args], { timeout: timeoutMs }, (error, _stdout, stderr) => {
      if (error) {
        const detail = stderr?.trim() || error.message
        reject(new Error(`${basename(file)} failed: ${detail}`))
        return
      }
      resolve()
    })
  })
}

export function resolveMacAppBundle(execPath: string): string | null {
  let current = execPath
  for (let i = 0; i < 6; i++) {
    if (current.endsWith('.app')) return current
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
  return null
}

export async function canSelfReplaceMacBundle(bundlePath: string | null): Promise<boolean> {
  if (!bundlePath || !bundlePath.endsWith('.app')) return false
  let canonical: string
  try {
    canonical = await realpath(bundlePath)
  } catch {
    return false
  }
  if (canonical.startsWith('/Volumes/')) return false
  if (canonical.includes('/AppTranslocation/')) return false
  try {
    const info = await stat(canonical)
    if (!info.isDirectory()) return false
    await access(canonical, fsConstants.W_OK)
    await access(dirname(canonical), fsConstants.W_OK)
    return true
  } catch {
    return false
  }
}

export async function extractMacZipAppBundle(zipPath: string, workRoot: string): Promise<{ stageDir: string; appPath: string }> {
  await mkdir(workRoot, { recursive: true })
  const stageDir = await mkdtemp(join(workRoot, 'extract-'))
  try {
    await runCommand('/usr/bin/ditto', ['-xk', zipPath, stageDir], 180_000)
    const entries = await readdir(stageDir, { withFileTypes: true })
    const bundleEntry = entries.find(entry => entry.isDirectory() && entry.name.endsWith('.app'))
    if (!bundleEntry) {
      throw new Error('Extracted archive does not contain a .app bundle')
    }
    const appPath = join(stageDir, bundleEntry.name)
    const plistPath = join(appPath, 'Contents', 'Info.plist')
    await access(plistPath, fsConstants.R_OK)
    await access(join(appPath, 'Contents', 'MacOS'), fsConstants.R_OK)
    return { stageDir, appPath }
  } catch (error) {
    await rm(stageDir, { recursive: true, force: true }).catch(() => {})
    throw error
  }
}

export function buildMacReplaceScript(): string {
  return `#!/bin/sh
set -eu

PARENT_PID="$1"
SOURCE_APP="$2"
TARGET_APP="$3"
STAGE_DIR="$4"
BACKUP_APP="\${TARGET_APP}.kona-backup-\$\$"

# Wait for the running Electron app to exit (up to 30 seconds).
WAITED=0
while kill -0 "$PARENT_PID" 2>/dev/null; do
  if [ "$WAITED" -ge 300 ]; then
    exit 1
  fi
  sleep 0.1
  WAITED=$((WAITED + 1))
done

if [ ! -d "$SOURCE_APP" ] || [ ! -d "$TARGET_APP" ]; then
  exit 1
fi

restore_backup() {
  if [ -d "$BACKUP_APP" ] && [ ! -d "$TARGET_APP" ]; then
    mv "$BACKUP_APP" "$TARGET_APP" 2>/dev/null || true
  fi
}
trap restore_backup EXIT

mv "$TARGET_APP" "$BACKUP_APP"
if ! mv "$SOURCE_APP" "$TARGET_APP"; then
  mv "$BACKUP_APP" "$TARGET_APP" 2>/dev/null || true
  exit 1
fi

# Clear quarantine flag on the freshly installed bundle if present.
/usr/bin/xattr -dr com.apple.quarantine "$TARGET_APP" 2>/dev/null || true

rm -rf "$BACKUP_APP" "$STAGE_DIR" 2>/dev/null || true
trap - EXIT

if [ "\${KONA_SKIP_RELAUNCH:-0}" != "1" ]; then
  /usr/bin/open -n "$TARGET_APP" >/dev/null 2>&1 || true
fi
`
}

export interface MacSelfReplaceOptions {
  zipPath: string
  targetAppPath: string
  workRoot: string
  parentPid?: number
  skipRelaunch?: boolean
}

export async function launchMacSelfReplace(options: MacSelfReplaceOptions): Promise<{ scriptPath: string; stageDir: string }> {
  const { zipPath, targetAppPath, workRoot, parentPid = process.pid, skipRelaunch = false } = options
  if (!(await canSelfReplaceMacBundle(targetAppPath))) {
    throw new Error('Current application bundle is not writable for in-place replacement')
  }
  const canonicalTarget = await realpath(targetAppPath)
  const { stageDir, appPath } = await extractMacZipAppBundle(zipPath, workRoot)
  const scriptPath = join(stageDir, 'apply-update.sh')
  await writeFile(scriptPath, buildMacReplaceScript(), 'utf8')
  await chmod(scriptPath, 0o700)

  const child = spawn('/bin/sh', [scriptPath, String(parentPid), appPath, canonicalTarget, stageDir], {
    detached: true,
    stdio: 'ignore',
    env: {
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      ...(skipRelaunch ? { KONA_SKIP_RELAUNCH: '1' } : {}),
    },
  })
  child.unref()
  return { scriptPath, stageDir }
}
