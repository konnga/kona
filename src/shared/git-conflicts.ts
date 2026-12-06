import type { FilePreview } from './files'

export interface GitConflictStage {
  stage: 1 | 2 | 3; label: string; oid: string | null; mode: string | null
  text: string | null; unavailable: string | null
}
export interface GitConflict {
  root: string; path: string; revision: string; version: string; operation: string; markerSize: number
  stages: GitConflictStage[]; working: FilePreview | null; missing: boolean; blocked: string | null
}
export interface GitConflictBridge {
  gitConflict(sessionId: string, path: string, revision: string): Promise<GitConflict>
  saveGitConflict(sessionId: string, path: string, revision: string, version: string, text: string): Promise<void>
  resolveGitConflict(sessionId: string, path: string, revision: string, version: string): Promise<void>
}

export interface ConflictBlock { from: number; to: number; ours: string; theirs: string; line: number }
// Git permits a per-path conflict-marker-size. Incomplete markers still block
// resolution; block choices are offered only for a complete structure.
export function conflictMarkers(text: string, markerSize = 7): number {
  const size = Math.min(7, Math.max(1, markerSize))
  const marker = new RegExp(`^(?:<{${size},}|>{${size},}|\\|{${size},})(?:\\s.*)?$|^={${size},}\\r?$`)
  return text.split('\n').filter(line => marker.test(line.replace(/\r$/, ''))).length
}
export function conflictBlocks(text: string, markerSize = 7): ConflictBlock[] {
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? [], blocks: ConflictBlock[] = []
  let offset = 0, start = -1, startLine = 0, length = 0, ours = '', theirs = '', phase = ''
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at]!, raw = line.replace(/\r?\n$/, ''), opening = new RegExp(`^(<{${Math.min(7, Math.max(1, markerSize))},})(?: .*)?$`).exec(raw)
    if (opening) { start = offset; startLine = at + 1; length = opening[1]!.length; ours = ''; theirs = ''; phase = 'ours' }
    else if (start >= 0 && raw === '='.repeat(length) && ['ours', 'base'].includes(phase)) phase = 'theirs'
    else if (start >= 0 && new RegExp(`^\\|{${length}}(?: .*)?$`).test(raw) && phase === 'ours') phase = 'base'
    else if (start >= 0 && new RegExp(`^>{${length}}(?: .*)?$`).test(raw) && phase === 'theirs') { blocks.push({ from: start, to: offset + line.length, ours, theirs, line: startLine }); start = -1; phase = '' }
    else if (start >= 0) { if (phase === 'ours') ours += line; else if (phase === 'theirs') theirs += line }
    offset += line.length
  }
  return blocks
}
