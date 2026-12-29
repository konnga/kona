import { z } from 'zod'
import { commitId, hash64, short, type RpcRouter } from './router'

export function registerFilesGitPrRoutes(router: RpcRouter): void {
  // Workspace files
  router
    .add('files.list', z.object({ method: z.literal('files.list'), id: short, path: z.string().max(4096), hidden: z.boolean() }), (p, { manager }) => manager.listFiles(p.id, p.path, p.hidden))
    .add('files.search', z.object({ method: z.literal('files.search'), id: short, query: z.string().trim().min(1).max(256) }), (p, { manager }) => manager.searchFiles(p.id, p.query))
    .add('files.search-text', z.object({
      method: z.literal('files.search-text'),
      id: short,
      query: z.string().min(1).max(512),
      options: z.object({
        caseSensitive: z.boolean().optional(),
        wholeWord: z.boolean().optional(),
        regex: z.boolean().optional(),
        include: z.string().max(1000).optional(),
        exclude: z.string().max(1000).optional(),
        maxMatches: z.number().int().min(1).max(2000).optional(),
      }).optional(),
    }), (p, { manager }) => manager.searchText(p.id, p.query, p.options))
    .add('files.read', z.object({ method: z.literal('files.read'), id: short, path: z.string().min(1).max(4096) }), (p, { manager }) => manager.readWorkspaceFile(p.id, p.path))
    .add('files.linked-image', z.object({ method: z.literal('files.linked-image'), id: short, itemId: short, href: z.string().min(1).max(4096) }).strict(), (p, { manager }) => manager.readLinkedImage(p.id, p.itemId, p.href))
    .add('files.save', z.object({ method: z.literal('files.save'), id: short, path: z.string().min(1).max(4096), revision: hash64, text: z.string().max(1048576) }), (p, { manager }) => manager.saveWorkspaceFile(p.id, p.path, p.revision, p.text))
    .add('files.create', z.object({ method: z.literal('files.create'), id: short, parentPath: z.string().max(4096), name: z.string().min(1).max(255), kind: z.enum(['file', 'directory']) }), (p, { manager }) => manager.createWorkspaceEntry(p.id, p.parentPath, p.name, p.kind))
    .add('files.rename', z.object({ method: z.literal('files.rename'), id: short, path: z.string().min(1).max(4096), newName: z.string().min(1).max(255) }), (p, { manager }) => manager.renameWorkspaceEntry(p.id, p.path, p.newName))
    .add('files.copy', z.object({ method: z.literal('files.copy'), id: short, sourcePath: z.string().min(1).max(4096), targetParentPath: z.string().max(4096) }), (p, { manager }) => manager.copyWorkspaceEntry(p.id, p.sourcePath, p.targetParentPath))
    .add('files.move', z.object({ method: z.literal('files.move'), id: short, sourcePath: z.string().min(1).max(4096), targetParentPath: z.string().max(4096) }), (p, { manager }) => manager.moveWorkspaceEntry(p.id, p.sourcePath, p.targetParentPath))

  // Git conflicts, operations, remotes, branches, history, staging & commit
  router
    .add('git.environment', z.object({ method: z.literal('git.environment') }).strict(), (_, { manager }) => manager.gitEnvironment())
    .add('git.configure', z.object({ method: z.literal('git.configure'), path: z.string().trim().min(1).max(4096).nullable() }).strict(), (p, { manager }) => manager.gitEnvironment(p.path))
    .add('git.conflict', z.object({ method: z.literal('git.conflict'), id: short, path: z.string().min(1).max(4096), revision: hash64 }), (p, { manager }) => manager.gitConflict(p.id, p.path, p.revision))
    .add('git.conflict-save', z.object({ method: z.literal('git.conflict-save'), id: short, path: z.string().min(1).max(4096), revision: hash64, version: hash64, text: z.string().max(1048576) }), (p, { manager }) => manager.saveGitConflict(p.id, p.path, p.revision, p.version, p.text))
    .add('git.conflict-resolve', z.object({ method: z.literal('git.conflict-resolve'), id: short, path: z.string().min(1).max(4096), revision: hash64, version: hash64 }), (p, { manager }) => manager.resolveGitConflict(p.id, p.path, p.revision, p.version))
    .add('git.init', z.object({ method: z.literal('git.init'), id: short }), (p, { manager }) => manager.gitInit(p.id))
    .add('git.state', z.object({ method: z.literal('git.state'), id: short }), (p, { manager }) => manager.gitState(p.id))
    .add('git.operation-prepare', z.object({ method: z.literal('git.operation-prepare'), id: short, action: z.enum(['continue', 'abort']), revision: hash64 }), (p, { manager }) => manager.prepareGitOperation(p.id, p.action, p.revision))
    .add('git.operation-apply', z.object({ method: z.literal('git.operation-apply'), id: short, planId: z.string().uuid() }), (p, { manager }) => manager.applyGitOperation(p.id, p.planId))
    .add('git.operation-discard', z.object({ method: z.literal('git.operation-discard'), id: short, planId: z.string().uuid() }), (p, { manager }) => manager.discardGitOperation(p.id, p.planId))
    .add('git.repository', z.object({ method: z.literal('git.repository'), id: short }), (p, { manager }) => manager.gitRepository(p.id))
    .add('git.remotes', z.object({ method: z.literal('git.remotes'), id: short }), (p, { manager }) => manager.gitRemotes(p.id))
    .add('git.sync', z.object({ method: z.literal('git.sync'), id: short, mode: z.enum(['fetch', 'pull']).optional() }), (p, { manager }) => manager.gitSync(p.id, p.mode))
    .add('git.push-prepare', z.object({ method: z.literal('git.push-prepare'), id: short, requestId: z.string().uuid(), input: z.object({ ref: z.string().min(1).max(500), tip: commitId, revision: hash64, remote: z.string().min(1).max(240), remoteRef: z.string().min(1).max(500) }) }), (p, { manager }) => manager.prepareGitPush(p.id, p.requestId, p.input))
    .add('git.push-discard', z.object({ method: z.literal('git.push-discard'), id: short, requestId: z.string().uuid() }), (p, { manager }) => manager.discardGitPush(p.id, p.requestId))
    .add('git.push-apply', z.object({ method: z.literal('git.push-apply'), id: short, planId: z.string().uuid() }), (p, { manager }) => manager.applyGitPush(p.id, p.planId))
    .add('git.branch-prepare', z.object({
      method: z.literal('git.branch-prepare'),
      id: short,
      revision: hash64,
      action: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('create'), name: z.string().min(1).max(240), startPoint: commitId }),
        z.object({ kind: z.literal('switch'), ref: z.string().min(1).max(500) }),
        z.object({ kind: z.literal('delete'), ref: z.string().min(1).max(500) }),
      ]),
    }), (p, { manager }) => manager.prepareGitBranch(p.id, p.action, p.revision))
    .add('git.branch-apply', z.object({ method: z.literal('git.branch-apply'), id: short, planId: z.string().uuid() }), (p, { manager }) => manager.applyGitBranch(p.id, p.planId))
    .add('git.log', z.object({ method: z.literal('git.log'), id: short, input: z.object({ ref: z.string().min(1).max(4096), tip: commitId.nullable(), revision: hash64, offset: z.number().int().min(0).max(9950), search: z.string().max(200), path: z.string().max(4096) }) }), (p, { manager }) => manager.gitLog(p.id, p.input))
    .add('git.comparison', z.object({ method: z.literal('git.comparison'), id: short, from: commitId.nullable(), to: commitId }), (p, { manager }) => manager.gitComparison(p.id, p.from, p.to))
    .add('git.branch-comparison', z.object({ method: z.literal('git.branch-comparison'), id: short, base: commitId, tip: commitId }), (p, { manager }) => manager.gitBranchComparison(p.id, p.base, p.tip))
    .add('git.history-patch', z.object({ method: z.literal('git.history-patch'), id: short, from: commitId.nullable(), to: commitId, path: z.string().min(1).max(4096) }), (p, { manager }) => manager.gitHistoryPatch(p.id, p.from, p.to, p.path))
    .add('git.history-file', z.object({ method: z.literal('git.history-file'), id: short, oid: commitId, path: z.string().min(1).max(4096) }), (p, { manager }) => manager.gitHistoryFile(p.id, p.oid, p.path))
    .add('git.preview', z.object({ method: z.literal('git.preview'), id: short, path: z.string().min(1).max(4096), side: z.enum(['unstaged', 'staged']), revision: hash64 }), (p, { manager }) => manager.gitPreview(p.id, p.path, p.side, p.revision))
    .add('git.stage', z.object({ method: z.literal('git.stage'), id: short, path: z.string().min(1).max(4096), revision: hash64 }), (p, { manager }) => manager.gitStage(p.id, p.path, p.revision, false))
    .add('git.unstage', z.object({ method: z.literal('git.unstage'), id: short, path: z.string().min(1).max(4096), revision: hash64 }), (p, { manager }) => manager.gitStage(p.id, p.path, p.revision, true))
    .add('git.stage-all', z.object({ method: z.literal('git.stage-all'), id: short, side: z.enum(['unstaged', 'staged']), revision: hash64 }), (p, { manager }) => manager.gitStageAll(p.id, p.side, p.revision))
    .add('git.restore-unstaged', z.object({ method: z.literal('git.restore-unstaged'), id: short, revision: hash64 }), (p, { manager }) => manager.gitRestoreUnstaged(p.id, p.revision))
    .add('git.restore-file', z.object({ method: z.literal('git.restore-file'), id: short, path: z.string().min(1).max(4096), revision: hash64 }), (p, { manager }) => manager.gitRestoreFile(p.id, p.path, p.revision))
    .add('git.hunk', z.object({ method: z.literal('git.hunk'), id: short, path: z.string().min(1).max(4096), side: z.enum(['unstaged', 'staged']), revision: hash64, hunkId: hash64 }), (p, { manager }) => manager.gitApplyHunk(p.id, p.path, p.side, p.revision, p.hunkId))
    .add('git.lines', z.object({ method: z.literal('git.lines'), id: short, path: z.string().min(1).max(4096), side: z.enum(['unstaged', 'staged']), revision: hash64, lineIds: z.array(hash64).min(1).max(2000) }), (p, { manager }) => manager.gitApplyLines(p.id, p.path, p.side, p.revision, p.lineIds))
    .add('git.commit', z.object({ method: z.literal('git.commit'), id: short, message: z.string().min(1).max(10000), revision: hash64 }), (p, { manager }) => manager.gitCommit(p.id, p.message, p.revision))

  // Pull requests
  router
    .add('pr.context', z.object({ method: z.literal('pr.context'), id: short }), (p, { manager }) => manager.pullRequestContext(p.id))
    .add('pr.configure', z.object({ method: z.literal('pr.configure'), command: z.string().min(1).max(4096) }), (p, { manager }) => manager.configureGitHub(p.command))
    .add('pr.prepare', z.object({
      method: z.literal('pr.prepare'),
      id: short,
      requestId: z.string().uuid(),
      input: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('link'), revision: hash64, url: z.string().min(1).max(2048) }),
        z.object({ kind: z.literal('create'), revision: hash64, ref: z.string().min(1).max(500), tip: commitId, headRemote: z.string().min(1).max(240), baseRemote: z.string().min(1).max(240), headBranch: z.string().min(1).max(240), baseBranch: z.string().max(240), title: z.string().min(1).max(256), body: z.string().max(60000), draft: z.boolean() }),
      ]),
    }), (p, { manager }) => manager.preparePullRequest(p.id, p.requestId, p.input))
    .add('pr.discard', z.object({ method: z.literal('pr.discard'), id: short, requestId: z.string().uuid() }), (p, { manager }) => manager.discardPullRequest(p.id, p.requestId))
    .add('pr.apply', z.object({ method: z.literal('pr.apply'), id: short, planId: z.string().uuid() }), (p, { manager }) => manager.applyPullRequest(p.id, p.planId))
    .add('pr.acknowledge', z.object({ method: z.literal('pr.acknowledge'), id: short, attemptId: z.string().uuid() }), (p, { manager }) => manager.acknowledgePullRequestAttempt(p.id, p.attemptId))
}
