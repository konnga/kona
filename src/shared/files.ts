export interface FileEntry { path: string; name: string; kind: 'directory' | 'file' | 'symlink' | 'other' }
export interface DirectoryListing { path: string; entries: FileEntry[]; truncated: boolean }
export interface FileSearch { paths: string[]; truncated: boolean }
export type FilePreview = { path: string; size: number; revision: string } & (
  { kind: 'text'; text: string; saveRevision: string | null; readOnlyReason: string | null } | { kind: 'image'; mime: string; data: string } | { kind: 'unsupported'; reason: string }
)
export type ImageFilePreview = Extract<FilePreview, { kind: 'image' }>
export interface FileBridge {
  searchFiles(sessionId: string, query: string): Promise<FileSearch>
  listFiles(sessionId: string, path: string, hidden: boolean): Promise<DirectoryListing>
  readWorkspaceFile(sessionId: string, path: string): Promise<FilePreview>
  saveWorkspaceFile(sessionId: string, path: string, revision: string, text: string): Promise<FilePreview>
}
