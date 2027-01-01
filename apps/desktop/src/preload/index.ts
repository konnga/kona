import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopBridge } from '@kona/shared/desktop'
import { RuntimeUpdateRequiredError, type RuntimeCallDeferred } from '@kona/shared/runtime'
const IPC_ERROR_PREFIX = /^Error invoking remote method '[^']+': (?:Error: )?/

async function runtimeCall<T>(request: unknown): Promise<T> {
  let result: unknown
  try {
    result = await ipcRenderer.invoke('runtime:call', request)
  } catch (cause) {
    if (cause instanceof Error) {
      const cleaned = cause.message.replace(IPC_ERROR_PREFIX, '')
      if (cleaned && cleaned !== cause.message) throw new Error(cleaned)
    }
    throw cause
  }
  if (result && typeof result === 'object' && (result as RuntimeCallDeferred).konaRuntimeDeferred === true && typeof (result as RuntimeCallDeferred).message === 'string') {
    // contextBridge preserves message across realms; the marker distinguishes deferred work from real failures.
    throw new RuntimeUpdateRequiredError(`[KONA_RUNTIME_UPDATE] ${(result as RuntimeCallDeferred).message}`)
  }
  return result as T
}


// Native controls overlay the content only on the macOS desktop window.
window.addEventListener('DOMContentLoaded', () => {
  if (process.argv.includes('--kona-integrated-titlebar')) document.documentElement.dataset.windowChrome = 'macos'
})

const desktop: DesktopBridge = {
  isMac: process.platform === 'darwin',
  setWorkspaceTabsVisible: visible => ipcRenderer.send('window:workspace-tabs-visible', visible),
  setKeepAwake: enabled => ipcRenderer.send('window:keep-awake', enabled),
  setZoomFactor: factor => ipcRenderer.send('window:zoom', factor),
  setWindowAppearance: (themeSource, backgroundColor) => ipcRenderer.send('window:appearance', { themeSource, backgroundColor }),
  openDataDirectory: () => ipcRenderer.invoke('app:open-data-dir'),
  gitEnvironment: () => runtimeCall({ method: 'git.environment' }),
  configureGit: path => runtimeCall({ method: 'git.configure', path }),
  chooseGitExecutable: () => ipcRenderer.invoke('app:choose-git-executable'),
  installGitClt: () => ipcRenderer.invoke('app:install-git-clt'),
  onBrowserShortcut: listener => {
    const handler = (_event: Electron.IpcRendererEvent, action: Parameters<typeof listener>[0], tabId: string) => listener(action, tabId)
    ipcRenderer.on('window:browser-shortcut', handler)
    return () => ipcRenderer.removeListener('window:browser-shortcut', handler)
  },
  currencyState: refresh => ipcRenderer.invoke('currency:read', refresh),
  setCurrency: currency => ipcRenderer.invoke('currency:set', currency),
  onCurrencyChange: listener => {
    const handler = (_event: Electron.IpcRendererEvent, value: Parameters<typeof listener>[0]) => listener(value)
    ipcRenderer.on('currency:changed', handler)
    return () => ipcRenderer.removeListener('currency:changed', handler)
  },
  localeState: () => ipcRenderer.invoke('locale:read'),
  setLocale: preference => ipcRenderer.invoke('locale:set', preference),
  onLocaleChange: listener => {
    const handler = (_event: Electron.IpcRendererEvent, value: Parameters<typeof listener>[0]) => listener(value)
    ipcRenderer.on('locale:changed', handler)
    return () => ipcRenderer.removeListener('locale:changed', handler)
  },
  appUpdateState: () => ipcRenderer.invoke('app-update:state'),
  checkForAppUpdate: options => ipcRenderer.invoke('app-update:check', options),
  downloadAppUpdate: () => ipcRenderer.invoke('app-update:download'),
  installAppUpdate: () => ipcRenderer.invoke('app-update:install'),
  openAppUpdateRelease: () => ipcRenderer.invoke('app-update:open-release'),
  setAppUpdatePreferences: patch => ipcRenderer.invoke('app-update:set-preferences', patch),
  onAppUpdateChange: listener => {
    const handler = (_event: Electron.IpcRendererEvent, value: Parameters<typeof listener>[0]) => listener(value)
    ipcRenderer.on('app-update:changed', handler)
    return () => ipcRenderer.removeListener('app-update:changed', handler)
  },
  starPromptRunCompleted: (count, runIds) => ipcRenderer.invoke('star-prompt:run-completed', count, runIds),
  starPromptDismiss: () => ipcRenderer.invoke('star-prompt:dismiss'),
  starPromptStar: () => ipcRenderer.invoke('star-prompt:star'),
  onStarPromptResolved: listener => {
    const handler = () => listener()
    ipcRenderer.on('star-prompt:resolved', handler)
    return () => ipcRenderer.removeListener('star-prompt:resolved', handler)
  },
  windowVisible: () => ipcRenderer.invoke('window:visible'),
  onWindowVisibility: listener => {
    const handler = (_event: Electron.IpcRendererEvent, visible: boolean) => listener(visible)
    ipcRenderer.on('window:visibility', handler)
    return () => ipcRenderer.removeListener('window:visibility', handler)
  },
  usageDashboard: (query, refresh) => runtimeCall({ method: 'usage.dashboard', query, refresh }),
  usageDetails: input => runtimeCall({ method: 'usage.details', input }),
  usagePriceSettings: () => runtimeCall({ method: 'usage.price-settings' }),
  usagePricePreview: (rule, remove, query) => runtimeCall({ method: 'usage.price-preview', rule, remove, query }),
  usagePriceSave: (rule, remove, revision) => runtimeCall({ method: 'usage.price-save', rule, remove, revision }),
  platformSettings: () => runtimeCall({ method: 'platform.settings' }),
  savePlatformSettings: settings => runtimeCall({ method: 'platform.settings-save', settings }),
  platformBudgetStatus: () => runtimeCall({ method: 'platform.budget' }),
  platformTestWebhook: url => runtimeCall({ method: 'platform.webhook-test', url }),
  platformRunGates: sessionId => runtimeCall({ method: 'platform.gates-run', sessionId }),
  platformGateRuns: sessionId => runtimeCall({ method: 'platform.gates-list', sessionId }),
  platformWorktrees: includeStatus => runtimeCall({ method: 'platform.worktrees', ...(includeStatus !== undefined ? { includeStatus } : {}) }),
  platformPruneWorktree: (projectId, path, deleteBranch) => runtimeCall({ method: 'platform.worktree-prune', projectId, path, deleteBranch }),
  portSnapshot: scope => runtimeCall({ method: 'ports.snapshot', ...(scope ? { scope } : {}) }),
  portLaunchTargets: projectId => runtimeCall({ method: 'ports.targets', ...(projectId ? { projectId } : {}) }),
  stopListeningPort: (port, pid) => runtimeCall({ method: 'ports.stop', port, pid }),
  prepareLaunchCommand: input => runtimeCall({ method: 'ports.prepare-launch', input }),
  platformIntegrateSubtask: (parentTaskId, childTaskId, mode) => runtimeCall({ method: 'platform.integrate-subtask', parentTaskId, childTaskId, mode }),
  platformCompares: () => runtimeCall({ method: 'platform.compares' }),
  platformCreateCompare: input => runtimeCall({ method: 'platform.compare-create', input }),
  platformPickCompareWinner: (compareId, sessionId, archiveOthers) => runtimeCall({ method: 'platform.compare-pick', compareId, sessionId, archiveOthers }),
  platformGlobalSearch: (query, projectId, agentId) => runtimeCall({ method: 'platform.search', query, ...(projectId ? { projectId } : {}), ...(agentId ? { agentId } : {}) }),
  platformAuditList: (limit, kind, sessionId) => runtimeCall({ method: 'platform.audit', ...(limit !== undefined ? { limit } : {}), ...(kind ? { kind } : {}), ...(sessionId ? { sessionId } : {}) }),
  platformRunScheduledJob: jobId => runtimeCall({ method: 'platform.job-run', jobId }),
  platformPromoteSession: (sessionId, title, goal) => runtimeCall({ method: 'platform.promote-session', sessionId, title, goal }),
  platformContextBundle: sessionId => runtimeCall({ method: 'platform.context-bundle', sessionId }),
  orchestrationWorkers: parentSessionId => runtimeCall({ method: 'orchestration.workers', ...(parentSessionId ? { parentSessionId } : {}) }),
  orchestrationDispatch: input => runtimeCall({ method: 'orchestration.dispatch', input }),
  orchestrationStopWorker: workerId => runtimeCall({ method: 'orchestration.stop', workerId }),
  orchestrationRedirectWorker: (workerId, note) => runtimeCall({ method: 'orchestration.redirect', workerId, note }),
  orchestrationReplyQuestion: (workerId, questionId, answer, by) => runtimeCall({ method: 'orchestration.reply-question', workerId, questionId, answer, by }),
  orchestrationForwardQuestionToParent: (workerId, questionId) => runtimeCall({ method: 'orchestration.forward-question', workerId, questionId }),
  orchestrationChildApprovals: parentSessionId => runtimeCall({ method: 'orchestration.child-approvals', parentSessionId }),
  orchestrationMcpConfig: () => runtimeCall({ method: 'orchestration.mcp-config' }),
  orchestrationPreviewWorktreeMerge: target => runtimeCall({ method: 'orchestration.worktree-preview', target }),
  orchestrationMergeWorktree: input => runtimeCall({ method: 'orchestration.worktree-merge', input }),
  orchestrationPresets: () => runtimeCall({ method: 'orchestration.presets' }),
  orchestrationSavePreset: input => runtimeCall({ method: 'orchestration.preset-save', input }),
  orchestrationDeletePreset: presetId => runtimeCall({ method: 'orchestration.preset-delete', presetId }),
  orchestrationLaunchPreset: input => runtimeCall({ method: 'orchestration.preset-launch', input }),
  orchestrationSessionPreset: sessionId => runtimeCall({ method: 'orchestration.session-preset', sessionId }),
  orchestrationDeliverWorker: workerId => runtimeCall({ method: 'orchestration.deliver-worker', workerId }),
  orchestrationTokenSavings: (parentSessionId, days) => runtimeCall({ method: 'orchestration.token-savings', ...(parentSessionId ? { parentSessionId } : {}), ...(days ? { days } : {}) }),
  blindReviews: () => runtimeCall({ method: 'blindReview.list' }),
  blindReviewCreate: input => runtimeCall({ method: 'blindReview.create', input }),
  blindReviewContinue: (id, note) => runtimeCall({ method: 'blindReview.continue', id, ...(note ? { note } : {}) }),
  blindReviewDelete: id => runtimeCall({ method: 'blindReview.delete', id }),
  sessionAttachedProjects: sessionId => runtimeCall({ method: 'phase3.attached-list', sessionId }),
  attachSessionProject: input => runtimeCall({ method: 'phase3.attached-add', input }),
  detachSessionProject: (sessionId, projectId) => runtimeCall({ method: 'phase3.attached-remove', sessionId, projectId }),
  inboxList: (projectId, provider, kind) => runtimeCall({ method: 'phase3.inbox-list', projectId, provider, ...(kind ? { kind } : {}) }),
  inboxGitHubComments: (projectId, issueNumber, kind) => runtimeCall({ method: 'phase3.inbox-gh-comments', projectId, issueNumber, ...(kind ? { kind } : {}) }),
  inboxIssueImage: (projectId, url) => runtimeCall({ method: 'phase3.inbox-issue-image', projectId, url }),
  inboxCommentGitHub: (projectId, issueNumber, body, kind) => runtimeCall({ method: 'phase3.inbox-comment-gh', projectId, issueNumber, body, ...(kind ? { kind } : {}) }),
  inboxSaveGitHubToken: token => runtimeCall({ method: 'phase3.inbox-github-token', token }),
  inboxGitHubStatus: () => runtimeCall({ method: 'phase3.inbox-github-status' }),
  inboxSaveLinearKey: apiKey => runtimeCall({ method: 'phase3.inbox-linear-key', apiKey }),
  inboxLinearStatus: () => runtimeCall({ method: 'phase3.inbox-linear-status' }),
  inboxIdeasList: () => runtimeCall({ method: 'phase3.inbox-ideas-list' }),
  inboxIdeaSave: input => runtimeCall({ method: 'phase3.inbox-idea-save', input }),
  inboxIdeaStatus: (id, status, taskId) => runtimeCall({ method: 'phase3.inbox-idea-status', id, status, ...(taskId !== undefined ? { taskId } : {}) }),
  inboxIdeaDelete: id => runtimeCall({ method: 'phase3.inbox-idea-delete', id }),
  companionStatus: () => runtimeCall({ method: 'phase3.companion-status' }),
  companionConfigure: (enabled, rotateToken) => runtimeCall({ method: 'phase3.companion-configure', enabled, ...(rotateToken ? { rotateToken } : {}) }),
  remoteHosts: () => runtimeCall({ method: 'phase3.remote-list' }),
  saveRemoteHost: input => runtimeCall({ method: 'phase3.remote-save', input }),
  removeRemoteHost: id => runtimeCall({ method: 'phase3.remote-remove', id }),
  probeRemoteHost: id => runtimeCall({ method: 'phase3.remote-probe', id }),
  remoteInspectRepo: (hostId, remotePath) => runtimeCall({ method: 'phase3.remote-inspect', hostId, ...(remotePath ? { remotePath } : {}) }),
  remoteCreateWorktree: (hostId, remotePath, name) => runtimeCall({ method: 'phase3.remote-worktree', hostId, remotePath, name }),
  sessionMetrics: (id, refresh) => runtimeCall({ method: 'sessions.metrics', id, refresh }),
  sessionGit: (id, refresh) => runtimeCall({ method: 'sessions.gitSummary', id, refresh }),
  agentUsage: (id, sessionId, refresh) => ipcRenderer.invoke('agent-usage:read', { id, sessionId, refresh }),
  watchAgentUsage: subscription => ipcRenderer.invoke('agent-usage:watch', subscription),
  unwatchAgentUsage: id => ipcRenderer.invoke('agent-usage:unwatch', id),
  onAgentUsage: listener => {
    const handler = (_event: Electron.IpcRendererEvent, value: Parameters<typeof listener>[0]) => listener(value)
    ipcRenderer.on('agent-usage:changed', handler)
    return () => ipcRenderer.removeListener('agent-usage:changed', handler)
  },
  browserState: () => ipcRenderer.invoke('browser:state'),
  browserOpen: url => ipcRenderer.invoke('browser:open', url),
  browserNavigate: (id, url) => ipcRenderer.invoke('browser:navigate', { id, url }),
  browserSelect: id => ipcRenderer.invoke('browser:select', id),
  browserClose: id => ipcRenderer.invoke('browser:close', id),
  browserAction: (id, action) => ipcRenderer.invoke('browser:action', { id, action }),
  browserViewport: value => ipcRenderer.invoke('browser:viewport', value),
  browserDiagnostics: id => ipcRenderer.invoke('browser:diagnostics', id),
  browserCapture: id => ipcRenderer.invoke('browser:capture', id),
  browserSetDesignMode: (id, enabled) => ipcRenderer.invoke('browser:design-mode', { id, enabled }),
  onBrowserDesignPick: listener => {
    const handler = (_event: Electron.IpcRendererEvent, tabId: string, element: Parameters<typeof listener>[1]) => listener(tabId, element)
    ipcRenderer.on('browser:design-pick', handler)
    return () => ipcRenderer.removeListener('browser:design-pick', handler)
  },
  onBrowserChange: listener => {
    const handler = (_event: Electron.IpcRendererEvent, state: Parameters<typeof listener>[0]) => listener(state)
    ipcRenderer.on('browser:changed', handler)
    return () => ipcRenderer.removeListener('browser:changed', handler)
  },
  prepareAgentInstall: id => runtimeCall({ method: 'agents.install-prepare', id }),
  installAgent: (id, planId) => runtimeCall({ method: 'agents.install', id, planId }),
  cancelAgentInstall: id => runtimeCall({ method: 'agents.install-cancel', id }),
  agentProfiles: id => runtimeCall({ method: 'agents.profiles', id }),
  createAgentProfile: input => ipcRenderer.invoke('agent-profile:create', input),
  selectAgentProfile: (id, profileId) => runtimeCall({ method: 'agents.profile-select', id, profileId }),
  removeAgentProfile: (id, profileId) => ipcRenderer.invoke('agent-profile:remove', { id, profileId }),
  modelProviders: () => runtimeCall({ method: 'providers.list' }),
  modelProviderApiKey: id => ipcRenderer.invoke('model-provider:api-key', { id }),
  saveModelProvider: input => ipcRenderer.invoke('model-provider:save', input),
  removeModelProvider: id => ipcRenderer.invoke('model-provider:remove', { id }),
  toggleModelProvider: (id, enabled) => runtimeCall({ method: 'providers.toggle', id, enabled }),
  testModelProvider: input => ipcRenderer.invoke('model-provider:test', input),
  fetchModelProviderModels: input => ipcRenderer.invoke('model-provider:fetch-models', input),
  previewCcSwitchImport: pickFile => ipcRenderer.invoke('model-provider:cc-switch-preview', pickFile),
  importCcSwitchProviders: input => ipcRenderer.invoke('model-provider:cc-switch-import', input),
  chooseAgentExecutable: () => ipcRenderer.invoke('agent:choose-executable'),
  nativeAccountStatus: id => runtimeCall({ method: 'agents.account-status', id }),
  signInNativeAccount: id => runtimeCall({ method: 'agents.account-signin', id }),
  cancelNativeAccountSignIn: id => runtimeCall({ method: 'agents.account-cancel', id }),
  capabilityEdit: (id, revision, kind, itemId) => runtimeCall({ method: 'capabilities.edit', id, revision, kind, itemId }),
  skillGroups: () => runtimeCall({method:'capabilities.groups'}),
  syncSkillBuddyGroups: () => runtimeCall({method:'capabilities.groups-sync-skillbuddy'}),
  saveSkillGroups: (revision, groups) => runtimeCall({method:'capabilities.groups-save',revision,groups}),
  scanInstructions: () => runtimeCall({ method: 'instructions.scan' }),
  readInstruction: path => runtimeCall({ method: 'instructions.read', path }),
  effectiveInstructionChain: (surface, projectRoot, targetDirectory, includeGlobal) =>
    runtimeCall({ method: 'instructions.effective-chain', surface, projectRoot, targetDirectory, ...(includeGlobal !== undefined ? { includeGlobal } : {}) }),
  prepareInstructionWrite: (path, content, expectedHash) =>
    runtimeCall({ method: 'instructions.write-prepare', path, content, expectedHash }),
  prepareInstructionDelete: (path, expectedHash) =>
    runtimeCall({ method: 'instructions.delete-prepare', path, expectedHash }),
  prepareInstructionBridge: (sourcePath, expectedHash) =>
    runtimeCall({ method: 'instructions.bridge-prepare', sourcePath, expectedHash }),
  applyInstructionPlan: planId => runtimeCall({ method: 'instructions.plan-apply', planId }),
  discardInstructionPlan: planId => runtimeCall({ method: 'instructions.plan-discard', planId }),
  restoreInstruction: operationId => runtimeCall({ method: 'instructions.restore', operationId }),
  capabilityContext: (agentId, projectId) => runtimeCall({ method: 'capabilities.context', agentId, projectId }),
  prepareSkillImport: (id,requestId,revision,targetId,drafts) => runtimeCall({method:'capabilities.skill-import',id,requestId,revision,targetId,drafts}),
  prepareCapabilityBatch: (id, requestId, revision, input) => runtimeCall({ method: 'capabilities.batch-prepare', id, requestId, revision, input }),
  prepareCapabilityChange: (id, requestId, revision, mutation) => runtimeCall({ method: 'capabilities.change-prepare', id, requestId, revision, mutation }),
  applyCapabilityChange: (id, planId) => runtimeCall({ method: 'capabilities.change-apply', id, planId }),
  discardCapabilityChange: (id, planId) => runtimeCall({ method: 'capabilities.change-discard', id, planId }),
  capabilityRecoveries: id => runtimeCall({ method: 'capabilities.change-recoveries', id }),
  prepareCapabilityRecovery: (id, requestId, recoveryId) => runtimeCall({ method: 'capabilities.change-restore', id, requestId, recoveryId }),
  inspectCapabilityRuntime: id => runtimeCall({ method: 'capabilities.runtime', id }),
  prepareMcpToggle: (id, requestId, revision, mcpId, enabled) => runtimeCall({ method: 'capabilities.toggle-prepare', id, requestId, revision, mcpId, enabled }),
  prepareMcpRestore: (id, requestId, recoveryId) => runtimeCall({ method: 'capabilities.restore-prepare', id, requestId, recoveryId }),
  applyMcpConfiguration: (id, planId) => runtimeCall({ method: 'capabilities.apply', id, planId }),
  discardMcpConfiguration: (id, planId) => runtimeCall({ method: 'capabilities.discard', id, planId }),
  mcpConfigurationRecoveries: id => runtimeCall({ method: 'capabilities.recoveries', id }),
  inspectAgentCapabilities: (id, includeResources) => runtimeCall({ method: 'capabilities.inspect', id, includeResources }),
  cancelCapabilityInspection: id => runtimeCall({ method: 'capabilities.cancel', id }),
  readCapabilitySkillBundle: (id, revision, skillId) => runtimeCall({ method: 'capabilities.skill-bundle', id, revision, skillId }),
  readCapabilitySkill: (id, revision, skillId) => runtimeCall({ method: 'capabilities.skill', id, revision, skillId }),
  searchSkillMarket: (source, query, page) => runtimeCall({ method: 'capabilities.skill-market-search', source, query, page }),
  inspectMarketSkill: (item,choice) => runtimeCall({ method: 'capabilities.skill-market-fetch', item, choice }),
  discoverLocalMcpPackages: () => runtimeCall({ method: 'capabilities.packages' }),
  searchMcpMarket: (query, page, source) => runtimeCall({ method: 'capabilities.mcp-market-search', query, page, source }),
  fetchMcpMarketCandidates: item => runtimeCall({ method: 'capabilities.mcp-market-fetch', item }),
  terminals: id => runtimeCall(id === undefined ? { method: 'terminal.list' } : { method: 'terminal.list', id }),
  openTerminal: (id, requestId, cols, rows) => runtimeCall({ method: 'terminal.open', id, requestId, cols, rows }),
  readTerminal: (id, terminalId, after) => runtimeCall({ method: 'terminal.read', id, terminalId, after }),
  writeTerminal: (id, terminalId, inputId, data) => runtimeCall({ method: 'terminal.write', id, terminalId, inputId, data }),
  resizeTerminal: (id, terminalId, cols, rows) => runtimeCall({ method: 'terminal.resize', id, terminalId, cols, rows }),
  closeTerminal: (id, terminalId) => runtimeCall({ method: 'terminal.close', id, terminalId }),
  onTerminalData: listener => {
    const handler = (_event: Electron.IpcRendererEvent, data: Parameters<typeof listener>[0]) => listener(data)
    ipcRenderer.on('terminal:data', handler)
    return () => ipcRenderer.removeListener('terminal:data', handler)
  },
  listFiles: (id, path, hidden) => runtimeCall({ method: 'files.list', id, path, hidden }),
  searchFiles: (id, query) => runtimeCall({ method: 'files.search', id, query }),
  searchText: (id, query, options) => runtimeCall({ method: 'files.search-text', id, query, options }),
  readWorkspaceFile: (id, path) => runtimeCall({ method: 'files.read', id, path }),
  readLinkedImage: (id, itemId, href) => runtimeCall({ method: 'files.linked-image', id, itemId, href }),
  saveWorkspaceFile: (id, path, revision, text) => runtimeCall({ method: 'files.save', id, path, revision, text }),
  createWorkspaceEntry: (id, parentPath, name, kind) => runtimeCall({ method: 'files.create', id, parentPath, name, kind }),
  renameWorkspaceEntry: (id, path, newName) => runtimeCall({ method: 'files.rename', id, path, newName }),
  copyWorkspaceEntry: (id, sourcePath, targetParentPath) => runtimeCall({ method: 'files.copy', id, sourcePath, targetParentPath }),
  moveWorkspaceEntry: (id, sourcePath, targetParentPath) => runtimeCall({ method: 'files.move', id, sourcePath, targetParentPath }),
  revealWorkspacePath: (id, path) => ipcRenderer.invoke('files:reveal', { id, path }),
  trashWorkspaceEntry: (id, path) => ipcRenderer.invoke('files:trash', { id, path }),
  createTask: input => runtimeCall({ method: 'tasks.create', ...input }),
  task: id => runtimeCall({ method: 'tasks.get', id }),
  taskPresets: () => runtimeCall({ method: 'presets.list' }),
  saveAgentRole: (id, revision, input) => runtimeCall({ method: 'presets.role-save', id, revision, input }),
  saveTaskTemplate: (id, revision, input) => runtimeCall({ method: 'presets.template-save', id, revision, input }),
  archiveTaskPreset: (kind, id, revision, archived) => runtimeCall({ method: 'presets.archive', kind, id, revision, archived }),
  prepareDelegation: (parentId, revision, input) => runtimeCall({ method: 'tasks.delegate-prepare', parentId, revision, input }),
  applyDelegation: (parentId, planId) => runtimeCall({ method: 'tasks.delegate-apply', parentId, planId }),
  discardDelegation: (parentId, planId) => runtimeCall({ method: 'tasks.delegate-discard', parentId, planId }),
  prepareTaskResult: (childId, revision, summary) => runtimeCall({ method: 'tasks.result-prepare', childId, revision, summary }),
  applyTaskResult: (childId, planId) => runtimeCall({ method: 'tasks.result-apply', childId, planId }),
  discardTaskResult: (childId, planId) => runtimeCall({ method: 'tasks.result-discard', childId, planId }),
  taskResultFeedback: (parentId, childId) => runtimeCall({ method: 'tasks.result-feedback', parentId, childId }),
  taskQueue: parentId => runtimeCall({ method: 'tasks.queue', parentId }),
  setTaskDependencies: (childId, revision, dependencies) => runtimeCall({ method: 'tasks.dependencies', childId, revision, dependencies }),
  prepareTaskQueue: (parentId, revision, taskIds, concurrency) => runtimeCall({ method: 'tasks.queue-prepare', parentId, revision, taskIds, concurrency }),
  applyTaskQueue: (parentId, planId) => runtimeCall({ method: 'tasks.queue-apply', parentId, planId }),
  discardTaskQueue: (parentId, planId) => runtimeCall({ method: 'tasks.queue-discard', parentId, planId }),
  controlTaskQueue: (parentId, batchId, revision, action) => runtimeCall({ method: 'tasks.queue-control', parentId, batchId, revision, action }),
  cancelQueuedTask: (parentId, entryId) => runtimeCall({ method: 'tasks.queue-cancel-entry', parentId, entryId }),
  editTask: (id, revision, content) => runtimeCall({ method: 'tasks.edit', id, revision, content }),
  linkTaskSession: (id, revision, sessionId) => runtimeCall({ method: 'tasks.link', id, revision, sessionId }),
  transitionTask: (id, revision, action, note) => runtimeCall({ method: 'tasks.transition', id, revision, action, note }),
  gitConflict: (id, path, revision) => runtimeCall({ method: 'git.conflict', id, path, revision }),
  saveGitConflict: (id, path, revision, version, text) => runtimeCall({ method: 'git.conflict-save', id, path, revision, version, text }),
  resolveGitConflict: (id, path, revision, version) => runtimeCall({ method: 'git.conflict-resolve', id, path, revision, version }),
  gitInit: id => runtimeCall({ method: 'git.init', id }),
  gitState: id => runtimeCall({ method: 'git.state', id }),
  prepareGitOperation: (id, action, revision) => runtimeCall({ method: 'git.operation-prepare', id, action, revision }),
  applyGitOperation: (id, planId) => runtimeCall({ method: 'git.operation-apply', id, planId }),
  discardGitOperation: (id, planId) => runtimeCall({ method: 'git.operation-discard', id, planId }),
  gitRepository: id => runtimeCall({ method: 'git.repository', id }),
  gitRemotes: id => runtimeCall({ method: 'git.remotes', id }),
  gitSync: (id, mode) => runtimeCall({ method: 'git.sync', id, ...(mode ? { mode } : {}) }),
  pullRequestContext: id => runtimeCall({ method: 'pr.context', id }),
  configureGitHub: command => runtimeCall({ method: 'pr.configure', command }),
  preparePullRequest: (id, requestId, input) => runtimeCall({ method: 'pr.prepare', id, requestId, input }),
  discardPullRequest: (id, requestId) => runtimeCall({ method: 'pr.discard', id, requestId }),
  applyPullRequest: (id, planId) => runtimeCall({ method: 'pr.apply', id, planId }),
  acknowledgePullRequestAttempt: (id, attemptId) => runtimeCall({ method: 'pr.acknowledge', id, attemptId }),
  prepareGitPush: (id, requestId, input) => runtimeCall({ method: 'git.push-prepare', id, requestId, input }),
  discardGitPush: (id, requestId) => runtimeCall({ method: 'git.push-discard', id, requestId }),
  applyGitPush: (id, planId) => runtimeCall({ method: 'git.push-apply', id, planId }),
  prepareGitBranch: (id, action, revision) => runtimeCall({ method: 'git.branch-prepare', id, action, revision }),
  applyGitBranch: (id, planId) => runtimeCall({ method: 'git.branch-apply', id, planId }),
  gitLog: (id, input) => runtimeCall({ method: 'git.log', id, input }),
  gitComparison: (id, from, to) => runtimeCall({ method: 'git.comparison', id, from, to }),
  gitBranchComparison: (id, base, tip) => runtimeCall({ method: 'git.branch-comparison', id, base, tip }),
  gitHistoryPatch: (id, from, to, path) => runtimeCall({ method: 'git.history-patch', id, from, to, path }),
  gitHistoryFile: (id, oid, path) => runtimeCall({ method: 'git.history-file', id, oid, path }),
  gitPreview: (id, path, side, revision) => runtimeCall({ method: 'git.preview', id, path, side, revision }),
  gitStage: (id, path, revision) => runtimeCall({ method: 'git.stage', id, path, revision }),
  gitUnstage: (id, path, revision) => runtimeCall({ method: 'git.unstage', id, path, revision }),
  gitStageAll: (id, side, revision) => runtimeCall({ method: 'git.stage-all', id, side, revision }),
  gitRestoreUnstaged: (id, revision) => runtimeCall({ method: 'git.restore-unstaged', id, revision }),
  gitRestoreFile: (id, path, revision) => runtimeCall({ method: 'git.restore-file', id, path, revision }),
  gitApplyHunk: (id, path, side, revision, hunkId) => runtimeCall({ method: 'git.hunk', id, path, side, revision, hunkId }),
  gitApplyLines: (id, path, side, revision, lineIds) => runtimeCall({ method: 'git.lines', id, path, side, revision, lineIds }),
  gitCommit: (id, message, revision) => runtimeCall({ method: 'git.commit', id, message, revision }),
  workbuddyAccountStatus: id => ipcRenderer.invoke('workbuddy-account:status', id),
  signInWorkbuddyAccount: id => ipcRenderer.invoke('workbuddy-account:signin', id),
  cancelWorkbuddyAccountSignIn: id => ipcRenderer.invoke('workbuddy-account:cancel', id),
  signOutWorkbuddyAccount: id => ipcRenderer.invoke('workbuddy-account:signout', id),
  onWorkbuddyAccountChange: listener => { const handler = () => listener(); ipcRenderer.on('workbuddy-account:changed', handler); return () => ipcRenderer.removeListener('workbuddy-account:changed', handler) },
  doubaoStatus: () => ipcRenderer.invoke('doubao:status'),
  configureDoubao: input => ipcRenderer.invoke('doubao:configure', input),
  authorizeDoubao: () => ipcRenderer.invoke('doubao:authorize'),
  cancelDoubaoAuthorization: () => ipcRenderer.invoke('doubao:cancel'),
  forgetDoubao: () => ipcRenderer.invoke('doubao:forget'),
  doubaoSessions: cursor => ipcRenderer.invoke('doubao:sessions', { cursor }),
  doubaoSession: id => ipcRenderer.invoke('doubao:session', { id }),
  doubaoMessages: (id, cursor) => ipcRenderer.invoke('doubao:messages', { id, cursor }),
  createDoubaoSession: name => ipcRenderer.invoke('doubao:create', { name }),
  sendDoubao: (id, text) => ipcRenderer.invoke('doubao:send', { id, text }),
  interruptDoubao: (id, messageId) => ipcRenderer.invoke('doubao:interrupt', { id, messageId }),
  onDoubaoChange: listener => {
    const handler = () => listener()
    ipcRenderer.on('doubao:changed', handler)
    return () => ipcRenderer.removeListener('doubao:changed', handler)
  },
  nativeSessions: input => runtimeCall({ method: 'native.list', ...input }),
  nativeHistory: input => runtimeCall({ method: 'native.read', ...input }),
  nativeItem: input => runtimeCall({ method: 'native.item', ...input }),
  nativeSubagent: input => runtimeCall({ method: 'native.subagent', ...input }),
  nativeImage: input => runtimeCall({ method: 'native.image', ...input }),
  linkNativeSession: input => runtimeCall({ method: 'native.link', ...input }),
  takeOverNativeTurn: (sessionId, turnId) => runtimeCall({ method: 'native.takeover', sessionId, turnId }),
  stopNativeTurn: (sessionId, turnId) => runtimeCall({ method: 'native.stop', sessionId, turnId }),
  workbuddyStatus: () => ipcRenderer.invoke('workbuddy:status'),
  configureWorkbuddy: input => ipcRenderer.invoke('workbuddy:configure', input),
  authorizeWorkbuddy: () => ipcRenderer.invoke('workbuddy:authorize'),
  cancelWorkbuddyAuthorization: () => ipcRenderer.invoke('workbuddy:cancel'),
  forgetWorkbuddy: () => ipcRenderer.invoke('workbuddy:forget'),
  checkWorkbuddy: () => ipcRenderer.invoke('workbuddy:check'),
  workbuddyMessages: input => ipcRenderer.invoke('workbuddy:messages', input),
  sendWorkbuddy: text => ipcRenderer.invoke('workbuddy:send', text),
  onWorkbuddyChange: listener => {
    const handler = () => listener()
    ipcRenderer.on('workbuddy:changed', handler)
    return () => ipcRenderer.removeListener('workbuddy:changed', handler)
  },
  chooseProject: () => ipcRenderer.invoke('project:choose') as Promise<string | null>,
  saveRunArtifact: (id, runId, path) => ipcRenderer.invoke('artifact:save', { kind: 'run', id, runId, path }),
  openImage: input => ipcRenderer.invoke('image:open', input),
  revealImage: input => ipcRenderer.invoke('image:reveal', input),
  saveImageCopy: input => ipcRenderer.invoke('image:save-copy', input),
  saveTaskArtifact: (id, receiptId, path) => ipcRenderer.invoke('artifact:save', { kind: 'task', id, receiptId, path }),
  openExternal: url => ipcRenderer.invoke('link:open', url),
  runtimeStatus: () => ipcRenderer.invoke('runtime:status'),
  reconnectRuntime: () => ipcRenderer.invoke('runtime:reconnect'),
  restartRuntime: () => ipcRenderer.invoke('runtime:restart'),
  snapshot: () => runtimeCall({ method: 'snapshot' }),
  refreshAgents: () => runtimeCall({ method: 'agents.refresh' }),
  configureAgent: (id, command) => runtimeCall({ method: 'agents.configure', id, command }),
  probeAgent: id => runtimeCall({ method: 'agents.probe', id }),
  checkAgentModel: id => runtimeCall({ method: 'agents.check-model', id }),
  cancelAgentModelCheck: id => runtimeCall({ method: 'agents.cancel-model-check', id }),
  agentModels: (projectId, agentId, profileId) => runtimeCall({ method: 'agents.models', projectId, agentId, ...(profileId !== undefined ? { profileId } : {}) }),
  sessionModels: id => runtimeCall({ method: 'sessions.models', id }),
  addProject: path => runtimeCall({ method: 'projects.add', path }),
  removeProject: id => runtimeCall({ method: 'projects.remove', id }),
  createSession: input => runtimeCall({ method: 'sessions.create', ...input }),
  session: id => runtimeCall({ method: 'sessions.get', id }),
  send: (id, text, attachmentIds, reviews, codexSelection, executionMode) => runtimeCall({ method: 'sessions.send', id, text, attachmentIds, reviews, codexSelection, executionMode }),
  codeReviews: (id, before) => runtimeCall({ method: 'reviews.list', id, before }),
  codeReview: (id, reviewId) => runtimeCall({ method: 'reviews.get', id, reviewId }),
  resolveCodeReview: (id, reviewId, resolved) => runtimeCall({ method: 'reviews.resolve', id, reviewId, resolved }),
  readAttachment: (id, attachmentId) => runtimeCall({ method: 'attachments.read', id, attachmentId }),
  importAttachment: input => runtimeCall({ method: 'attachments.import', ...input }),
  stop: id => runtimeCall({ method: 'sessions.stop', id }),
  answer: input => runtimeCall({ method: 'sessions.answer', ...input }),
  rename: (id, title) => runtimeCall({ method: 'sessions.rename', id, title }),
  archive: (id, archived) => runtimeCall({ method: 'sessions.archive', id, archived }),
  deleteSession: id => runtimeCall({ method: 'sessions.delete', id }),
  hideNativeThread: (projectId, agentId, profileId, nativeId) => runtimeCall({ method: 'native.hide', projectId, agentId, profileId, nativeId }),
  changes: id => runtimeCall({ method: 'sessions.changes', id }),
  sessionRuns: (id, before) => runtimeCall({ method: 'runs.list', id, before }),
  runResults: (id, runId) => runtimeCall({ method: 'runs.get', id, runId }),
  runAnswer: (id, runId) => runtimeCall({ method: 'runs.answer', id, runId }),
  taskResultReceipt: (id, runId) => runtimeCall({ method: 'tasks.result-receipt', id, runId }),
  taskArtifact: (id, receiptId, path) => runtimeCall({ method: 'tasks.artifact', id, receiptId, path }),
  runArtifact: (id, runId, path) => runtimeCall({ method: 'runs.artifact', id, runId, path }),
  runEvidence: (id, runId, key) => runtimeCall({ method: 'runs.evidence', id, runId, key }),
  diff: (id, path) => runtimeCall({ method: 'sessions.diff', id, path }),
  handoff: (id, agentId, instruction) => runtimeCall({ method: 'sessions.handoff', id, agentId, instruction }),
  steer: (id, text) => runtimeCall({ method: 'sessions.steer', id, text }),
  forkSession: (id, beforeItemId, editedText) => runtimeCall({ method: 'sessions.fork', id, beforeItemId, editedText }),
  onChange: listener => {
    const handler = (_event: Electron.IpcRendererEvent, notice: Parameters<typeof listener>[0]) => listener(notice)
    ipcRenderer.on('runtime:changed', handler)
    return () => ipcRenderer.removeListener('runtime:changed', handler)
  },
}

contextBridge.exposeInMainWorld('desktop', desktop)
