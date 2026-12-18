import { t } from './i18n'
import { computed, reactive } from 'vue'
import type { WorkspaceContext } from '../../shared/workspace'
import type { FilePreview } from '../../shared/files'
import type { GitConflict } from '../../shared/git-conflicts'
export type TextFile = Extract<FilePreview, { kind: 'text' }>
export interface FileDraft { sessionId: string; path: string; base: TextFile; text: string; saving: boolean; error: string; disk: FilePreview | null }
export const fileDrafts = reactive(new Map<string, FileDraft>())
const maxFileDrafts = 32
export const draftLimitMessage = t('已有 {0} 个未保存文件，请先保存或放弃部分修改。', { 0: maxFileDrafts })
const cleanDraft = (draft: FileDraft) => !draft.saving && draft.text === draft.base.text
export const fileDraftsFull = computed(() => fileDrafts.size >= maxFileDrafts && ![...fileDrafts.values()].some(cleanDraft))
export const draftKey = (sessionId: string, path: string) => JSON.stringify([sessionId, path])
export interface ConflictDraft { sessionId: string; path: string; base: GitConflict; text: string; saving: boolean }
export const conflictDrafts = reactive(new Map<string, ConflictDraft>())
export const conflictText = (value: GitConflict) => value.working?.kind === 'text' ? value.working.text : ''
export const dirtyConflictDraft = (draft: ConflictDraft) => draft.text !== conflictText(draft.base) || draft.saving
export const dirtyFiles = computed(() => [...[...fileDrafts.values()].filter(draft => draft.text !== draft.base.text || draft.saving), ...[...conflictDrafts.values()].filter(dirtyConflictDraft)])
export function openConflictDraft(sessionId: string, base: GitConflict): ConflictDraft {
  const key = draftKey(sessionId, base.path), previous = conflictDrafts.get(key)
  if (previous && dirtyConflictDraft(previous)) return previous
  if (conflictDrafts.size >= 16) for (const [key, value] of conflictDrafts) if (!dirtyConflictDraft(value)) conflictDrafts.delete(key)
  if (!previous && conflictDrafts.size >= 16) throw new Error(t('已有 16 个未保存的冲突草稿，请先保存或放弃。'))
  conflictDrafts.set(key, { sessionId, path: base.path, base, text: conflictText(base), saving: false })
  return conflictDrafts.get(key)!
}
export function openDraft(sessionId: string, file: TextFile): FileDraft {
  const key = draftKey(sessionId, file.path), previous = fileDrafts.get(key)
  if (previous) return previous
  // Clean closed editors can be released. Unsaved documents are never evicted.
  if (fileDraftsFull.value) throw new Error(draftLimitMessage)
  if (fileDrafts.size >= maxFileDrafts) {
    for (const [key, draft] of fileDrafts) if (cleanDraft(draft)) { fileDrafts.delete(key); break }
  }
  fileDrafts.set(key, { sessionId, path: file.path, base: file, text: file.text, saving: false, error: '', disk: null })
  return fileDrafts.get(key)!
}
export function discardDraft(sessionId: string, path: string) { const key = draftKey(sessionId, path); if (!fileDrafts.get(key)?.saving) fileDrafts.delete(key) }
export const workspaceFileVersions = reactive<Record<string, number>>({})
function sharesRoot(root: string, cwd: string) { return root === cwd || cwd.startsWith(root + '/') || root.startsWith(cwd + '/') }
export function workspaceDirtyFiles(root: string, sessions: WorkspaceContext[]) {
  return dirtyFiles.value.filter(draft => { const session = sessions.find(session => session.id === draft.sessionId); return !session || sharesRoot(root, session.cwd) })
}
export function invalidateWorkspaceFiles(root: string, sessions: WorkspaceContext[]) {
  for (const session of sessions) if (sharesRoot(root, session.cwd)) {
    for (const [key, draft] of fileDrafts) if (draft.sessionId === session.id && !draft.saving && draft.text === draft.base.text) fileDrafts.delete(key)
    workspaceFileVersions[session.id] = (workspaceFileVersions[session.id] ?? 0) + 1
  }
}
