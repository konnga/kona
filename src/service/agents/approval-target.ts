import { isAbsolute, relative } from 'node:path'
import type { DriverItem } from './driver'
import { record } from './json-process'

export function approvalPath(path: unknown, cwd: string): Pick<DriverItem, 'approvalTarget'> {
  if (typeof path !== 'string' || !path.trim() || path.length > 4096 || /^[a-z][a-z\d+.-]*:\/\//i.test(path)) return {}
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(path)) return {}
  const local = isAbsolute(path) ? relative(cwd, path) : path
  const outside = local === '..' || local.startsWith('../') || local.startsWith('..\\') || isAbsolute(local)
  const label = outside ? path : local || '.'
  // Preserve the filename when the full path does not fit.
  return { approvalTarget: label.length <= 144 ? label : '\u2026' + label.slice(-143) }
}

export function fileToolTarget(name: unknown, rawInput: unknown, cwd: string): Pick<DriverItem, 'approvalTarget'> {
  const input = record(rawInput)
  switch (name) {
    case 'Read': case 'Write': case 'Edit': case 'MultiEdit':
      return approvalPath(input.file_path ?? input.path, cwd)
    case 'NotebookEdit':
      return approvalPath(input.notebook_path, cwd)
    default:
      return {}
  }
}
