import { isAbsolute, relative } from 'node:path'
import { validResultPath } from '../run-results'

export function evidencePaths(paths: unknown[], cwd: string): string[] {
  return paths.filter((path): path is string => typeof path === 'string').map(path => isAbsolute(path) ? relative(cwd, path) : path)
    .filter(validResultPath).slice(0, 100)
}
