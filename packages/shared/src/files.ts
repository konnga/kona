export interface FileEntry { path: string; name: string; kind: 'directory' | 'file' | 'symlink' | 'other' }
export interface DirectoryListing { path: string; entries: FileEntry[]; truncated: boolean }
export interface FileSearch { paths: string[]; truncated: boolean }
export interface TextSearchOptions {
  caseSensitive?: boolean | undefined
  wholeWord?: boolean | undefined
  regex?: boolean | undefined
  include?: string | undefined
  exclude?: string | undefined
  maxMatches?: number | undefined
}
export interface TextSearchMatch {
  line: number
  column: number
  endColumn: number
  text: string
  matchStart: number
  matchEnd: number
}
export interface TextSearchFileResult {
  path: string
  matches: TextSearchMatch[]
  totalMatches: number
}
export interface TextSearchResult {
  files: TextSearchFileResult[]
  totalFiles: number
  totalMatches: number
  truncated: boolean
}
export type FilePreview = { path: string; size: number; revision: string } & (
  { kind: 'text'; text: string; saveRevision: string | null; readOnlyReason: string | null } | { kind: 'image'; mime: string; data: string } | { kind: 'unsupported'; reason: string }
)
export type ImageFilePreview = Extract<FilePreview, { kind: 'image' }>
export interface FileBridge {
  searchFiles(sessionId: string, query: string): Promise<FileSearch>
  searchText(sessionId: string, query: string, options?: TextSearchOptions): Promise<TextSearchResult>
  listFiles(sessionId: string, path: string, hidden: boolean): Promise<DirectoryListing>
  readWorkspaceFile(sessionId: string, path: string): Promise<FilePreview>
  /** Image explicitly linked by a conversation message; the backend re-checks the record, so the renderer never names an arbitrary file. */
  readLinkedImage(sessionId: string, itemId: string, href: string): Promise<FilePreview>
  saveWorkspaceFile(sessionId: string, path: string, revision: string, text: string): Promise<FilePreview>
  createWorkspaceEntry(sessionId: string, parentPath: string, name: string, kind: 'file' | 'directory'): Promise<FileEntry>
  renameWorkspaceEntry(sessionId: string, path: string, newName: string): Promise<FileEntry>
  copyWorkspaceEntry(sessionId: string, sourcePath: string, targetParentPath: string): Promise<FileEntry>
  moveWorkspaceEntry(sessionId: string, sourcePath: string, targetParentPath: string): Promise<FileEntry>
}
