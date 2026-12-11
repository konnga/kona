import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopBridge } from '../shared/desktop'
import { RuntimeUpdateRequiredError, type RuntimeCallDeferred } from '../shared/runtime'
async function runtimeCall<T>(request: unknown): Promise<T> {
  const result = await ipcRenderer.invoke('runtime:call', request)
  if (result && typeof result === 'object' && (result as RuntimeCallDeferred).konaRuntimeDeferred === true && typeof result.message === 'string') {
    // contextBridge preserves message across realms; the marker distinguishes deferred work from real failures.
    throw new RuntimeUpdateRequiredError(`[KONA_RUNTIME_UPDATE] ${result.message}`)
  }
  return result
}


// Native controls overlay the content only on the macOS desktop window.
window.addEventListener('DOMContentLoaded', () => {
  if (process.argv.includes('--kona-integrated-titlebar')) document.documentElement.dataset.windowChrome = 'macos'
})

const desktop: DesktopBridge = {
  isMac: process.platform === 'darwin',
  setWorkspaceTabsVisible: visible => ipcRenderer.send('window:workspace-tabs-visible', visible),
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
  usageRetrySource: id => runtimeCall({ method: 'usage.retry-source', id }),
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
  chooseAgentExecutable: () => ipcRenderer.invoke('agent:choose-executable'),
  nativeAccountStatus: id => runtimeCall({ method: 'agents.account-status', id }),
  signInNativeAccount: id => runtimeCall({ method: 'agents.account-signin', id }),
  cancelNativeAccountSignIn: id => runtimeCall({ method: 'agents.account-cancel', id }),
  capabilityEdit: (id, revision, kind, itemId) => runtimeCall({ method: 'capabilities.edit', id, revision, kind, itemId }),
  skillGroups: () => runtimeCall({method:'capabilities.groups'}),
  saveSkillGroups: (revision, groups) => runtimeCall({method:'capabilities.groups-save',revision,groups}),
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
  terminals: id => runtimeCall({ method: 'terminal.list', id }),
  openTerminal: (id, requestId, cols, rows) => runtimeCall({ method: 'terminal.open', id, requestId, cols, rows }),
  readTerminal: (id, terminalId, after) => runtimeCall({ method: 'terminal.read', id, terminalId, after }),
  writeTerminal: (id, terminalId, inputId, data) => runtimeCall({ method: 'terminal.write', id, terminalId, inputId, data }),
  resizeTerminal: (id, terminalId, cols, rows) => runtimeCall({ method: 'terminal.resize', id, terminalId, cols, rows }),
  closeTerminal: (id, terminalId) => runtimeCall({ method: 'terminal.close', id, terminalId }),
  listFiles: (id, path, hidden) => runtimeCall({ method: 'files.list', id, path, hidden }),
  searchFiles: (id, query) => runtimeCall({ method: 'files.search', id, query }),
  readWorkspaceFile: (id, path) => runtimeCall({ method: 'files.read', id, path }),
  saveWorkspaceFile: (id, path, revision, text) => runtimeCall({ method: 'files.save', id, path, revision, text }),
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
  gitState: id => runtimeCall({ method: 'git.state', id }),
  prepareGitOperation: (id, action, revision) => runtimeCall({ method: 'git.operation-prepare', id, action, revision }),
  applyGitOperation: (id, planId) => runtimeCall({ method: 'git.operation-apply', id, planId }),
  discardGitOperation: (id, planId) => runtimeCall({ method: 'git.operation-discard', id, planId }),
  gitRepository: id => runtimeCall({ method: 'git.repository', id }),
  gitRemotes: id => runtimeCall({ method: 'git.remotes', id }),
  pullRequestContext: id => runtimeCall({ method: 'pr.context', id }),
  configureGitHub: command => runtimeCall({ method: 'pr.configure', command }),
  preparePullRequest: (id, requestId, input) => runtimeCall({ method: 'pr.prepare', id, requestId, input }),
  discardPullRequest: (id, requestId) => runtimeCall({ method: 'pr.discard', id, requestId }),
  applyPullRequest: (id, planId) => runtimeCall({ method: 'pr.apply', id, planId }),
  acknowledgePullRequestAttempt: (id, attemptId) => runtimeCall({ method: 'pr.acknowledge', id, attemptId }),
  gitOutgoing: (id, input) => runtimeCall({ method: 'git.outgoing', id, input }),
  prepareGitPush: (id, requestId, input) => runtimeCall({ method: 'git.push-prepare', id, requestId, input }),
  discardGitPush: (id, requestId) => runtimeCall({ method: 'git.push-discard', id, requestId }),
  applyGitPush: (id, planId) => runtimeCall({ method: 'git.push-apply', id, planId }),
  prepareGitBranch: (id, action, revision) => runtimeCall({ method: 'git.branch-prepare', id, action, revision }),
  applyGitBranch: (id, planId) => runtimeCall({ method: 'git.branch-apply', id, planId }),
  gitLog: (id, input) => runtimeCall({ method: 'git.log', id, input }),
  gitCommitDetail: (id, oid) => runtimeCall({ method: 'git.commit-detail', id, oid }),
  gitComparison: (id, from, to) => runtimeCall({ method: 'git.comparison', id, from, to }),
  gitBranchComparison: (id, base, tip) => runtimeCall({ method: 'git.branch-comparison', id, base, tip }),
  gitHistoryPatch: (id, from, to, path) => runtimeCall({ method: 'git.history-patch', id, from, to, path }),
  gitPreview: (id, path, side, revision) => runtimeCall({ method: 'git.preview', id, path, side, revision }),
  gitStage: (id, path, revision) => runtimeCall({ method: 'git.stage', id, path, revision }),
  gitUnstage: (id, path, revision) => runtimeCall({ method: 'git.unstage', id, path, revision }),
  gitStageAll: (id, side, revision) => runtimeCall({ method: 'git.stage-all', id, side, revision }),
  gitRestoreUnstaged: (id, revision) => runtimeCall({ method: 'git.restore-unstaged', id, revision }),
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
  revealImage: input => ipcRenderer.invoke('image:reveal', input),
  saveImageCopy: input => ipcRenderer.invoke('image:save-copy', input),
  saveTaskArtifact: (id, receiptId, path) => ipcRenderer.invoke('artifact:save', { kind: 'task', id, receiptId, path }),
  openExternal: url => ipcRenderer.invoke('link:open', url),
  runtimeStatus: () => ipcRenderer.invoke('runtime:status'),
  reconnectRuntime: () => ipcRenderer.invoke('runtime:reconnect'),
  snapshot: () => runtimeCall({ method: 'snapshot' }),
  refreshAgents: () => runtimeCall({ method: 'agents.refresh' }),
  configureAgent: (id, command) => runtimeCall({ method: 'agents.configure', id, command }),
  probeAgent: id => runtimeCall({ method: 'agents.probe', id }),
  checkAgentModel: id => runtimeCall({ method: 'agents.check-model', id }),
  cancelAgentModelCheck: id => runtimeCall({ method: 'agents.cancel-model-check', id }),
  agentModels: (projectId, agentId) => runtimeCall({ method: 'agents.models', projectId, agentId }),
  sessionModels: id => runtimeCall({ method: 'sessions.models', id }),
  addProject: path => runtimeCall({ method: 'projects.add', path }),
  createSession: input => runtimeCall({ method: 'sessions.create', ...input }),
  session: id => runtimeCall({ method: 'sessions.get', id }),
  send: (id, text, attachmentIds, reviews, codexSelection) => runtimeCall({ method: 'sessions.send', id, text, attachmentIds, reviews, codexSelection }),
  codeReviews: (id, before) => runtimeCall({ method: 'reviews.list', id, before }),
  codeReview: (id, reviewId) => runtimeCall({ method: 'reviews.get', id, reviewId }),
  resolveCodeReview: (id, reviewId, resolved) => runtimeCall({ method: 'reviews.resolve', id, reviewId, resolved }),
  readAttachment: (id, attachmentId) => runtimeCall({ method: 'attachments.read', id, attachmentId }),
  importAttachment: input => runtimeCall({ method: 'attachments.import', ...input }),
  stop: id => runtimeCall({ method: 'sessions.stop', id }),
  answer: input => runtimeCall({ method: 'sessions.answer', ...input }),
  rename: (id, title) => runtimeCall({ method: 'sessions.rename', id, title }),
  archive: (id, archived) => runtimeCall({ method: 'sessions.archive', id, archived }),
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
  onChange: listener => {
    const handler = (_event: Electron.IpcRendererEvent, notice: Parameters<typeof listener>[0]) => listener(notice)
    ipcRenderer.on('runtime:changed', handler)
    return () => ipcRenderer.removeListener('runtime:changed', handler)
  },
}

contextBridge.exposeInMainWorld('desktop', desktop)
