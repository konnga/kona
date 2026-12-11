import type { Manifest } from 'material-icon-theme'
import manifest from 'material-icon-theme/dist/material-icons.json'

const theme: Manifest = manifest
type Association = 'fileNames' | 'fileExtensions' | 'folderNames' | 'folderNamesExpanded' | 'rootFolderNames' | 'rootFolderNamesExpanded'
interface IconOptions { directory?: boolean; expanded?: boolean; root?: boolean; light?: boolean }

export function fileIconName(path: string, { directory, expanded, root, light }: IconOptions = {}): string {
  const parts = path.toLowerCase().split(/[\\/]/)
  const name = parts.at(-1) ?? '', parent = parts.at(-2)
  const variant = light ? theme.light : undefined

  function match(table: Association, names: string[]) {
    const keys = parent ? [...names.map(key => `${parent}/${key}`), ...names] : names
    for (const key of keys) {
      const id = variant?.[table]?.[key] ?? theme[table]?.[key]
      if (typeof id === 'string') return id
    }
  }

  let id: string
  if (directory) {
    const names = root ? 'rootFolderNames' : 'folderNames'
    const fallback = root ? 'rootFolder' : 'folder'
    id = (expanded ? match(`${names}Expanded`, [name]) : undefined) ?? match(names, [name])
      ?? (expanded ? variant?.[`${fallback}Expanded`] ?? theme[`${fallback}Expanded`] : undefined)
      ?? variant?.[fallback] ?? theme[fallback] ?? 'folder'
  } else {
    const extensions = name.split('.').slice(1)
    const suffixes = extensions.map((_, index) => extensions.slice(index).join('.'))
    id = match('fileNames', [name]) ?? match('fileExtensions', suffixes) ?? variant?.file ?? theme.file ?? 'file'
  }
  return theme.iconDefinitions?.[id]?.iconPath.split('/').at(-1) ?? 'file.svg'
}
