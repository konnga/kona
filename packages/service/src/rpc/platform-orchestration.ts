import { z } from 'zod'
import { agentId } from '../agents/catalog'
import { short, type RpcRouter } from './router'

export function registerPlatformOrchestrationRoutes(router: RpcRouter): void {
  // Platform governance
  router
    .add('platform.settings', z.object({ method: z.literal('platform.settings') }).strict(), (_p, { manager }) => manager.governance.getSettings())
    .add('platform.settings-save', z.object({ method: z.literal('platform.settings-save'), settings: z.unknown() }).strict(), (p, { manager }) => manager.governance.saveSettings(p.settings))
    .add('platform.budget', z.object({ method: z.literal('platform.budget') }).strict(), (_p, { manager }) => manager.governance.budgetStatus())
    .add('platform.webhook-test', z.object({ method: z.literal('platform.webhook-test'), url: z.string().min(1).max(2000) }).strict(), (p, { manager }) => manager.governance.testWebhook(p.url))
    .add('platform.gates-run', z.object({ method: z.literal('platform.gates-run'), sessionId: short }).strict(), (p, { manager }) => manager.governance.runGates(p.sessionId, false))
    .add('platform.gates-list', z.object({ method: z.literal('platform.gates-list'), sessionId: short }).strict(), (p, { manager }) => manager.governance.getGateRuns(p.sessionId))
    .add('platform.worktrees', z.object({ method: z.literal('platform.worktrees'), includeStatus: z.boolean().optional() }).strict(), (p, { manager }) => manager.governance.listWorktrees(p.includeStatus !== undefined ? { includeStatus: p.includeStatus } : undefined))
    .add('platform.worktree-prune', z.object({ method: z.literal('platform.worktree-prune'), projectId: short, path: z.string().min(1).max(4096), deleteBranch: z.boolean() }).strict(), (p, { manager }) => manager.governance.pruneWorktree(p.projectId, p.path, p.deleteBranch))
    .add('ports.snapshot', z.object({ method: z.literal('ports.snapshot'), scope: z.enum(['project', 'all']).optional() }).strict(), (p, { manager }) => manager.ports.snapshot(p.scope ?? 'project'))
    .add('ports.targets', z.object({ method: z.literal('ports.targets'), projectId: short.optional() }).strict(), (p, { manager }) => manager.ports.launchTargets(p.projectId))
    .add('ports.stop', z.object({ method: z.literal('ports.stop'), port: z.number().int().min(1).max(65535), pid: z.number().int().min(2).max(2147483647) }).strict(), (p, { manager }) => manager.ports.stopListeningPort(p.port, p.pid))
    .add('ports.prepare-launch', z.object({
      method: z.literal('ports.prepare-launch'),
      input: z.object({
        workspaceId: short,
        command: z.string().min(1).max(600),
        autoPort: z.boolean().optional(),
        preferredPort: z.number().int().min(1024).max(65535).optional(),
        takeover: z.object({
          port: z.number().int().min(1).max(65535),
          pid: z.number().int().min(2).max(2147483647),
        }).strict().optional(),
      }).strict(),
    }).strict(), (p, { manager }) => manager.ports.prepareLaunchCommand(p.input))
    .add('platform.integrate-subtask', z.object({ method: z.literal('platform.integrate-subtask'), parentTaskId: short, childTaskId: short, mode: z.enum(['cherry-pick', 'merge']) }).strict(), (p, { manager }) => manager.governance.integrateSubtask(p.parentTaskId, p.childTaskId, p.mode))
    .add('platform.compares', z.object({ method: z.literal('platform.compares') }).strict(), (_p, { manager }) => manager.governance.listCompares())
    .add('platform.compare-create', z.object({
      method: z.literal('platform.compare-create'),
      input: z.object({
        projectId: short,
        title: z.string().max(120),
        prompt: z.string().min(1).max(20000),
        candidates: z.array(z.object({ agentId: short, model: z.string().max(240).optional() }).strict()).min(2).max(4),
      }).strict(),
    }).strict(), (p, { manager }) => manager.governance.createCompare({ ...p.input, candidates: p.input.candidates.map(c => ({ agentId: agentId(c.agentId), ...(c.model ? { model: c.model } : {}) })) }))
    .add('platform.compare-pick', z.object({ method: z.literal('platform.compare-pick'), compareId: short, sessionId: short, archiveOthers: z.boolean() }).strict(), (p, { manager }) => manager.governance.pickCompareWinner(p.compareId, p.sessionId, p.archiveOthers))
    .add('platform.search', z.object({ method: z.literal('platform.search'), query: z.string().min(1).max(400), projectId: short.optional(), agentId: short.optional() }).strict(), (p, { manager }) => manager.governance.globalSearch(p.query, p.projectId, p.agentId ? agentId(p.agentId) : undefined))
    .add('platform.audit', z.object({ method: z.literal('platform.audit'), limit: z.number().int().min(1).max(500).optional(), kind: z.enum(['approval', 'tool', 'gate', 'worktree', 'handoff', 'compare', 'schedule', 'rules']).optional(), sessionId: short.optional() }).strict(), (p, { manager }) => manager.governance.listAudit(p.limit, p.kind, p.sessionId))
    .add('platform.job-run', z.object({ method: z.literal('platform.job-run'), jobId: short }).strict(), (p, { manager }) => manager.governance.runScheduledJob(p.jobId))
    .add('platform.promote-session', z.object({ method: z.literal('platform.promote-session'), sessionId: short, title: z.string().max(200), goal: z.string().max(20000) }).strict(), (p, { manager }) => manager.governance.promoteSessionToTask(p.sessionId, p.title, p.goal))
    .add('platform.context-bundle', z.object({ method: z.literal('platform.context-bundle'), sessionId: short }).strict(), (p, { manager }) => manager.governance.buildContextBundle(p.sessionId))

  // Multi-agent orchestration & blind review
  router
    .add('orchestration.workers', z.object({ method: z.literal('orchestration.workers'), parentSessionId: short.optional() }).strict(), (p, { manager }) => manager.orchestration.listWorkers(p.parentSessionId))
    .add('orchestration.dispatch', z.object({
      method: z.literal('orchestration.dispatch'),
      input: z.object({
        parentSessionId: short,
        agentId: short,
        title: z.string().max(120),
        goal: z.string().min(1).max(16000),
        mode: z.enum(['readonly', 'worktree']),
        model: z.string().max(240).optional(),
        deliveryMode: z.enum(['auto', 'silent']).optional(),
        contextMode: z.enum(['compact', 'full']).optional(),
      }).strict(),
    }).strict(), (p, { manager }) => manager.orchestration.dispatchWorker({ ...p.input, agentId: agentId(p.input.agentId) }))
    .add('orchestration.stop', z.object({ method: z.literal('orchestration.stop'), workerId: short }).strict(), (p, { manager }) => manager.orchestration.stopWorker(p.workerId))
    .add('orchestration.redirect', z.object({ method: z.literal('orchestration.redirect'), workerId: short, note: z.string().min(1).max(4000) }).strict(), (p, { manager }) => manager.orchestration.redirectWorker(p.workerId, p.note))
    .add('orchestration.ask-caller', z.object({ method: z.literal('orchestration.ask-caller'), childSessionId: short, question: z.string().min(1).max(2000), options: z.array(z.string().max(120)).max(6).optional() }).strict(), (p, { manager }) => manager.orchestration.askCaller(p.childSessionId, p.question, p.options))
    .add('orchestration.reply-question', z.object({ method: z.literal('orchestration.reply-question'), workerId: short, questionId: short, answer: z.string().min(1).max(4000), by: z.enum(['caller', 'user']) }).strict(), (p, { manager }) => manager.orchestration.replyQuestion(p.workerId, p.questionId, p.answer, p.by))
    .add('orchestration.forward-question', z.object({ method: z.literal('orchestration.forward-question'), workerId: short, questionId: short }).strict(), (p, { manager }) => manager.orchestration.forwardQuestionToParent(p.workerId, p.questionId))
    .add('orchestration.child-approvals', z.object({ method: z.literal('orchestration.child-approvals'), parentSessionId: short }).strict(), (p, { manager }) => manager.orchestration.childApprovals(p.parentSessionId))
    .add('orchestration.mcp-config', z.object({ method: z.literal('orchestration.mcp-config') }).strict(), (_p, { manager }) => manager.orchestration.mcpConfig())
    .add('orchestration.worktree-preview', z.object({ method: z.literal('orchestration.worktree-preview'), target: z.object({ workerId: short.optional(), sessionId: short.optional() }).strict() }).strict(), (p, { manager }) => manager.orchestration.previewWorktreeMerge(p.target))
    .add('orchestration.worktree-merge', z.object({ method: z.literal('orchestration.worktree-merge'), input: z.object({ workerId: short.optional(), sessionId: short.optional(), mode: z.enum(['merge', 'squash']), autoCommitDirty: z.boolean().optional(), cleanupWorktree: z.boolean().optional(), commitMessage: z.string().max(240).optional() }).strict() }).strict(), (p, { manager }) => manager.orchestration.mergeWorktree(p.input))
    .add('orchestration.presets', z.object({ method: z.literal('orchestration.presets') }).strict(), (_p, { manager }) => manager.orchestration.listPresets())
    .add('orchestration.preset-save', z.object({
      method: z.literal('orchestration.preset-save'),
      input: z.object({
        id: short.optional(),
        name: z.string().min(1).max(80),
        description: z.string().max(300),
        leadAgentId: short,
        leadModel: z.string().max(240).optional(),
        autoOrchestrationMcp: z.boolean(),
        deliveryMode: z.enum(['auto', 'silent']).optional(),
        contextMode: z.enum(['compact', 'full']).optional(),
        leadPrompt: z.string().max(4000),
        members: z.array(z.object({
          role: z.enum(['planner', 'implementer', 'reviewer', 'researcher']),
          label: z.string().max(60),
          agentId: short,
          model: z.string().max(240).optional(),
          mode: z.enum(['readonly', 'worktree']),
          instruction: z.string().max(2000),
        }).strict()).min(1).max(6),
      }).strict(),
    }).strict(), (p, { manager }) => manager.orchestration.savePreset({
      ...p.input,
      leadAgentId: agentId(p.input.leadAgentId),
      members: p.input.members.map(m => ({ ...m, agentId: agentId(m.agentId) })),
    }))
    .add('orchestration.preset-delete', z.object({ method: z.literal('orchestration.preset-delete'), presetId: short }).strict(), (p, { manager }) => manager.orchestration.deletePreset(p.presetId))
    .add('orchestration.preset-launch', z.object({ method: z.literal('orchestration.preset-launch'), input: z.object({ projectId: short, presetId: short, goal: z.string().min(1).max(16000), title: z.string().max(120).optional() }).strict() }).strict(), (p, { manager }) => manager.orchestration.launchPreset(p.input))
    .add('orchestration.session-preset', z.object({ method: z.literal('orchestration.session-preset'), sessionId: short }).strict(), (p, { manager }) => manager.orchestration.sessionPreset(p.sessionId))
    .add('orchestration.deliver-worker', z.object({ method: z.literal('orchestration.deliver-worker'), workerId: short }).strict(), (p, { manager }) => manager.orchestration.deliverWorker(p.workerId))
    .add('orchestration.token-savings', z.object({ method: z.literal('orchestration.token-savings'), parentSessionId: short.optional(), days: z.number().int().min(1).max(365).optional() }).strict(), (p, { manager }) => manager.orchestration.tokenSavings(p.parentSessionId, p.days))
    .add('blindReview.list', z.object({ method: z.literal('blindReview.list') }).strict(), (_p, { manager }) => manager.orchestration.listBlindReviews())
    .add('blindReview.create', z.object({
      method: z.literal('blindReview.create'),
      input: z.object({
        projectId: short,
        title: z.string().max(120),
        topic: z.string().min(1).max(12000),
        mode: z.enum(['roundtable', 'review']),
        anonymous: z.boolean(),
        members: z.array(z.object({ agentId: short, model: z.string().max(240).optional(), role: z.enum(['chair', 'author', 'reviewer', 'participant']) }).strict()).min(2).max(5),
      }).strict(),
    }).strict(), (p, { manager }) => manager.orchestration.createBlindReview({ ...p.input, members: p.input.members.map(m => ({ ...m, agentId: agentId(m.agentId) })) }))
    .add('blindReview.continue', z.object({ method: z.literal('blindReview.continue'), id: short, note: z.string().max(4000).optional() }).strict(), (p, { manager }) => manager.orchestration.continueBlindReview(p.id, p.note))
    .add('blindReview.delete', z.object({ method: z.literal('blindReview.delete'), id: short }).strict(), (p, { manager }) => manager.orchestration.deleteBlindReview(p.id))

  // Attached projects, issue inbox, companion server & remote SSH hosts (method names kept for wire compat)
  router
    .add('phase3.attached-list', z.object({ method: z.literal('phase3.attached-list'), sessionId: short }).strict(), (p, { manager }) => manager.attachedProjects.list(p.sessionId))
    .add('phase3.attached-add', z.object({ method: z.literal('phase3.attached-add'), input: z.object({ sessionId: short, projectId: short, mode: z.enum(['readonly', 'worktree']) }).strict() }).strict(), (p, { manager }) => manager.attachedProjects.attach(p.input))
    .add('phase3.attached-remove', z.object({ method: z.literal('phase3.attached-remove'), sessionId: short, projectId: short }).strict(), (p, { manager }) => manager.attachedProjects.detach(p.sessionId, p.projectId))
    .add('phase3.inbox-list', z.object({ method: z.literal('phase3.inbox-list'), projectId: short, provider: z.enum(['github', 'linear']), kind: z.enum(['issues', 'pulls']).optional() }).strict(), (p, { manager }) => manager.inbox.list(p.projectId, p.provider, p.kind))
    .add('phase3.inbox-gh-comments', z.object({ method: z.literal('phase3.inbox-gh-comments'), projectId: short, issueNumber: short, kind: z.enum(['issue', 'pull_request']).optional() }).strict(), (p, { manager }) => manager.inbox.listGitHubComments(p.projectId, p.issueNumber, p.kind))
    .add('phase3.inbox-issue-image', z.object({ method: z.literal('phase3.inbox-issue-image'), projectId: short, url: z.string().min(8).max(2048) }).strict(), (p, { manager }) => manager.inbox.fetchIssueImage(p.projectId, p.url))
    .add('phase3.inbox-comment-gh', z.object({ method: z.literal('phase3.inbox-comment-gh'), projectId: short, issueNumber: short, body: z.string().min(1).max(12000), kind: z.enum(['issue', 'pull_request']).optional() }).strict(), (p, { manager }) => manager.inbox.commentGitHub(p.projectId, p.issueNumber, p.body, p.kind))
    .add('phase3.inbox-github-token', z.object({ method: z.literal('phase3.inbox-github-token'), token: z.string().max(500) }).strict(), (p, { manager }) => manager.inbox.saveGitHubToken(p.token))
    .add('phase3.inbox-github-status', z.object({ method: z.literal('phase3.inbox-github-status') }).strict(), (_p, { manager }) => manager.inbox.githubStatus())
    .add('phase3.inbox-linear-key', z.object({ method: z.literal('phase3.inbox-linear-key'), apiKey: z.string().max(500) }).strict(), (p, { manager }) => manager.inbox.saveLinearKey(p.apiKey))
    .add('phase3.inbox-linear-status', z.object({ method: z.literal('phase3.inbox-linear-status') }).strict(), (_p, { manager }) => manager.inbox.linearStatus())
    .add('phase3.inbox-ideas-list', z.object({ method: z.literal('phase3.inbox-ideas-list') }).strict(), (_p, { manager }) => manager.inbox.listIdeas())
    .add('phase3.inbox-idea-save', z.object({ method: z.literal('phase3.inbox-idea-save'), input: z.object({ id: short.optional(), title: z.string().min(1).max(200), body: z.string().max(20000).optional(), projectId: short.nullable().optional(), tags: z.array(z.string().max(32)).max(12).optional() }).strict() }).strict(), (p, { manager }) => manager.inbox.saveIdea(p.input))
    .add('phase3.inbox-idea-status', z.object({ method: z.literal('phase3.inbox-idea-status'), id: short, status: z.enum(['open', 'promoted', 'archived']), taskId: short.nullable().optional() }).strict(), (p, { manager }) => manager.inbox.setIdeaStatus(p.id, p.status, p.taskId))
    .add('phase3.inbox-idea-delete', z.object({ method: z.literal('phase3.inbox-idea-delete'), id: short }).strict(), (p, { manager }) => manager.inbox.deleteIdea(p.id))
    .add('phase3.companion-status', z.object({ method: z.literal('phase3.companion-status') }).strict(), (_p, { manager }) => manager.companion.status())
    .add('phase3.companion-configure', z.object({ method: z.literal('phase3.companion-configure'), enabled: z.boolean(), rotateToken: z.boolean().optional() }).strict(), (p, { manager }) => manager.companion.configure(p.enabled, p.rotateToken))
    .add('phase3.remote-list', z.object({ method: z.literal('phase3.remote-list') }).strict(), (_p, { manager }) => manager.remoteHosts.list())
    .add('phase3.remote-save', z.object({ method: z.literal('phase3.remote-save'), input: z.object({ id: short.optional(), name: z.string().min(1).max(80), host: z.string().min(1).max(200), user: z.string().max(80), port: z.number().int().min(1).max(65535), defaultPath: z.string().max(500) }).strict() }).strict(), (p, { manager }) => manager.remoteHosts.save(p.input))
    .add('phase3.remote-remove', z.object({ method: z.literal('phase3.remote-remove'), id: short }).strict(), (p, { manager }) => manager.remoteHosts.remove(p.id))
    .add('phase3.remote-probe', z.object({ method: z.literal('phase3.remote-probe'), id: short }).strict(), (p, { manager }) => manager.remoteHosts.probe(p.id))
    .add('phase3.remote-inspect', z.object({ method: z.literal('phase3.remote-inspect'), hostId: short, remotePath: z.string().max(500).optional() }).strict(), (p, { manager }) => manager.remoteHosts.inspectRepo(p.hostId, p.remotePath))
    .add('phase3.remote-worktree', z.object({ method: z.literal('phase3.remote-worktree'), hostId: short, remotePath: z.string().max(500), name: z.string().min(1).max(60) }).strict(), (p, { manager }) => manager.remoteHosts.createWorktree(p.hostId, p.remotePath, p.name))
}
