export interface FileEntry { path: string; name: string; kind: 'directory' | 'file' | 'symlink' | 'other' }
export interface DirectoryListing { path: string; entries: FileEntry[]; truncated: boolean }
export type FilePreview = { path: string; size: number; revision: string } & (
  { kind: 'text'; text: string; saveRevision: string | null; readOnlyReason: string | null } | { kind: 'image'; mime: string; data: string } | { kind: 'unsupported'; reason: string }
)
export interface FileBridge {
  listFiles(sessionId: string, path: string, hidden: boolean): Promise<DirectoryListing>
  readWorkspaceFile(sessionId: string, path: string): Promise<FilePreview>
  saveWorkspaceFile(sessionId: string, path: string, revision: string, text: string): Promise<FilePreview>
}
