import { attachWindowVisibility, registerWindowVisibilityIPC } from './window-visibility'
import { attachWindowShortcuts } from './window-shortcuts'
import { registerCurrencyIPC } from './currency-ipc'
import type { CurrencyPreferences } from './currency'
import { registerLocaleIPC } from './locale-ipc'
import { readStoredLocaleSync, type LocalePreferences } from './locale'
import { registerAppUpdateIPC } from './app-update-ipc'
import { registerStarPromptIPC } from './star-prompt-ipc'
import type { AppUpdaterService } from './app-updater'
import { ensureLocaleCatalog, setLocale as setSharedLocale, t } from '@kona/shared/i18n'
import { AgentProfileCredentials } from './agent-profile-credentials'
import { callRuntimeRequest } from './runtime-request'
import { validateProfile } from '@kona/shared/agent-profile-schema'
import { claudeModelMappingSchema, customEnvSchema, modelProviderModelSchema, validateStoredModelProvider } from '@kona/shared/model-provider-schema'
import { isLocalProviderEndpoint, parseProviderProfileId, type ModelProvider } from '@kona/shared/model-providers'
import { buildCcSwitchPreview, defaultCcSwitchDbPath, displayCcSwitchPath, findMatchingExistingProvider, readCcSwitchProviders } from './cc-switch-import'
import { existsSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { realpath } from 'node:fs/promises'
import { registerImageIPC } from './image-ipc'
import { registerFileIPC } from './file-ipc'
import { writeFileCopy } from './file-copy'
import { randomUUID } from 'node:crypto'
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, powerSaveBlocker, shell } from 'electron'
import { attachBrowser, registerBrowserIPC } from './browser'
import { fileURLToPath } from 'node:url'
import { basename, dirname, isAbsolute, join, relative } from 'node:path'
import { ServiceClient } from './service-client'
import { RuntimeUpdateRequiredError, type RuntimeCallDeferred } from '@kona/shared/runtime'
import { attachAgentUsage, createAgentUsageMonitor, registerAgentUsageIPC } from './agent-usage-ipc'
import type { AgentUsageMonitor } from './agent-usage-monitor'
import { WorkBuddyConnection } from './workbuddy'
import { EncryptedCredentialStore } from './credential-store'
import { DoubaoConnection } from './doubao'
import { z } from 'zod'
import { WorkbuddyAccount } from './workbuddy-account'
import { isWorkbuddyAgent } from '@kona/shared/workbuddy-runtime'
import type { WorkbuddyAgent } from '@kona/shared/workbuddy-account'
import type { AgentInfo, Snapshot } from '@kona/shared/protocol'

app.setName('Kona')
if (process.env.KONA_HOME) app.setPath('userData', process.env.KONA_HOME)
else if (!app.isPackaged && process.env.KONA_DEV_PORT) app.setPath('userData', join(app.getPath('appData'), 'Kona-dev-' + process.env.KONA_DEV_PORT))
const singleInstance = app.requestSingleInstanceLock()
if (!singleInstance) app.quit()
let usageMonitor: AgentUsageMonitor | undefined
let currencyPreferences: CurrencyPreferences | undefined
let localePreferences: LocalePreferences | undefined
let appUpdater: AppUpdaterService | undefined
let keepAwakeBlockerId: number | null = null
async function syncServiceLocale(locale: string): Promise<void> {
  if (service.status().state !== 'connected') return
  await service.call({ method: 'internal.locale-set', locale }).catch(() => {})
}
function applyKeepAwake(enabled: boolean) {
  if (process.env.KONA_TEST_MODE === '1') return
  if (enabled) {
    if (keepAwakeBlockerId === null || !powerSaveBlocker.isStarted(keepAwakeBlockerId)) {
      keepAwakeBlockerId = powerSaveBlocker.start('prevent-app-suspension')
    }
  } else if (keepAwakeBlockerId !== null) {
    if (powerSaveBlocker.isStarted(keepAwakeBlockerId)) powerSaveBlocker.stop(keepAwakeBlockerId)
    keepAwakeBlockerId = null
  }
}
const service = new ServiceClient(app.getPath('userData'), notice => {
  for (const window of BrowserWindow.getAllWindows()) window.webContents.send('runtime:changed', notice)
  if (notice.reason === 'connected' || notice.reason === 'disconnected' || notice.reason === 'runtime-status') usageMonitor?.reconnect()
  if (notice.reason === 'connected' && localePreferences) void localePreferences.get().then(state => syncServiceLocale(state.locale)).catch(() => {})
}, {
  systemLocale: () => {
    try { return app.getSystemLocale() || app.getLocale() || '' } catch { return '' }
  },
  onTerminalData: event => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('terminal:data', event)
    }
  },
})
usageMonitor = createAgentUsageMonitor(service, async target => {
  if (isWorkbuddyAgent(target.agentId)) {
    const bound = target.sessionId ? ((await service.call({ method: 'sessions.get', id: target.sessionId })) as import('@kona/shared/protocol').SessionDetail).session.profileId ?? '' : undefined
    try { await attachWorkbuddyAccount(target.agentId, bound) } catch {}
    return
  }
  const profiles = await service.call({ method: 'agents.profiles', id: 'dsh' }) as import('@kona/shared/agent-profiles').AgentProfileView
  const selected = target.sessionId ? ((await service.call({ method: 'sessions.get', id: target.sessionId })) as import('@kona/shared/protocol').SessionDetail).session.profileId ?? '' : profiles.selectedId
  if (parseProviderProfileId(selected)) await service.call({ method: 'internal.provider-secrets', secrets: await providerCredentials.all() })
  else if (profiles.profiles.some(profile => profile.id === selected && profile.kind === 'api')) await service.call({ method: 'internal.profile-secrets', secrets: await profileCredentials.all() })
})
let workbuddy: WorkBuddyConnection | undefined
let doubao: DoubaoConnection | undefined
const profileCredentials = new AgentProfileCredentials(new EncryptedCredentialStore(join(app.getPath('userData'), 'agent-profiles.credentials'), t('模型服务')))
const providerCredentials = new AgentProfileCredentials(new EncryptedCredentialStore(join(app.getPath('userData'), 'model-providers.credentials'), t('模型供应商')))
const workbuddyAccounts = new Map<string, WorkbuddyAccount>()
async function workbuddyProfile(id: WorkbuddyAgent, profileId?: string) {
  const listing = await service.call({ method: 'agents.profiles', id }) as import('@kona/shared/agent-profiles').AgentProfileView
  const selected = profileId ?? listing.selectedId
  if (selected && !listing.profiles.some(profile => profile.id === selected && profile.kind === 'native')) throw new Error(t('WorkBuddy 账号配置无效。'))
  const key = selected ? `${id}:${selected}` : id
  let account = workbuddyAccounts.get(key)
  if (!account) {
    account = new WorkbuddyAccount(id, new EncryptedCredentialStore(join(app.getPath('userData'), `${id}-${selected}-account.credentials`), id), url => shell.openExternal(url), () => {
      for (const window of BrowserWindow.getAllWindows()) { window.webContents.send('workbuddy-account:changed'); window.webContents.send('runtime:changed', {}) }
    }); workbuddyAccounts.set(key, account)
  }
  return { account, profileId: selected }
}
async function attachWorkbuddyAccount(id: WorkbuddyAgent, boundProfile?: string): Promise<void> {
  if (boundProfile && parseProviderProfileId(boundProfile)) return
  if (boundProfile === undefined) {
    const listing = await service.call({ method: 'agents.profiles', id }) as import('@kona/shared/agent-profiles').AgentProfileView
    if (listing.selectedId && parseProviderProfileId(listing.selectedId)) return
  }
  const { account, profileId } = await workbuddyProfile(id, boundProfile)
  const auth = await account.credential()
  await service.call({ method: 'internal.workbuddy-auth', id, ...(profileId ? { profileId } : {}), credential: { access: auth.access, expiresAt: auth.expiresAt, uid: auth.uid, domain: auth.domain, enterpriseId: auth.enterpriseId } })
}
async function withAccountStatus(agents: AgentInfo[]): Promise<AgentInfo[]> {
  if (service.status().state !== 'connected') return agents
  return Promise.all(agents.map(async agent => {
    if (!isWorkbuddyAgent(agent.id)) return agent
    if (agent.selectedProfile?.kind === 'api') return { ...agent, accountConnected: true }
    try { const status = await (await workbuddyProfile(agent.id, agent.selectedProfile?.id ?? '')).account.status(); return { ...agent, accountConnected: status.signedIn && !status.signingIn } }
    catch { return { ...agent, accountConnected: false, detail: t('账号文件无法读取，请在账号入口检查或移除本机登录。') } }
  }))
}

function resolveDevIcon(): string | undefined {
  if (app.isPackaged) return undefined
  const candidate = fileURLToPath(new URL('../../resources/icon.png', import.meta.url))
  return existsSync(candidate) ? candidate : undefined
}

function createWindow(): void {
  const rendererUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL
  const devRendererUrl = rendererUrl ? new URL(rendererUrl).href : undefined
  const devIcon = resolveDevIcon()
  const window = new BrowserWindow({
    title: 'Kona',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1917' : '#ffffff',
    ...(process.platform !== 'darwin' && devIcon ? { icon: devIcon } : {}),
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hidden' as const, trafficLightPosition: { x: 16, y: 20 } } : {}),
    width: 1180,
    height: 800,
    minWidth: 380,
    minHeight: 560,
    show: false,
    webPreferences: {
      preload: fileURLToPath(new URL('../preload/index.cjs', import.meta.url)),
      additionalArguments: process.platform === 'darwin' ? ['--kona-integrated-titlebar'] : [],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  window.setMenuBarVisibility(false)
  window.webContents.ipc.on('window:keep-awake', (event, enabled: unknown) => {
    if (event.senderFrame !== window.webContents.mainFrame) return
    applyKeepAwake(enabled === true)
  })
  window.webContents.ipc.on('window:zoom', (event, factor: unknown) => {
    if (event.senderFrame !== window.webContents.mainFrame) return
    if (typeof factor === 'number' && Number.isFinite(factor)) {
      window.webContents.setZoomFactor(Math.min(1.5, Math.max(0.8, factor)))
    }
  })
  window.webContents.ipc.on('window:appearance', (event, payload: unknown) => {
    if (event.senderFrame !== window.webContents.mainFrame || !payload || typeof payload !== 'object') return
    const { themeSource, backgroundColor } = payload as { themeSource?: unknown; backgroundColor?: unknown }
    if (themeSource === 'system' || themeSource === 'light' || themeSource === 'dark') {
      if (nativeTheme.themeSource !== themeSource) nativeTheme.themeSource = themeSource
    }
    if (typeof backgroundColor === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(backgroundColor)) {
      if (!window.isDestroyed()) window.setBackgroundColor(backgroundColor)
    }
  })
  attachWindowShortcuts(window)
  attachBrowser(window)
  attachWindowVisibility(window)
  attachAgentUsage(window, usageMonitor!)
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => {
    // Vite reloads the entry page when its optimized dependencies change.
    if (event.url !== devRendererUrl) event.preventDefault()
  })
  window.webContents.on('will-prevent-unload', event => {
    const choice = dialog.showMessageBoxSync(window, { type: 'warning', title: t('有未保存的文件'), message: t('文件修改尚未保存，仍要关闭窗口吗？'), detail: t('关闭后将丢弃当前窗口中的文件草稿。'), buttons: [t('继续编辑'), t('丢弃并关闭')], defaultId: 0, cancelId: 0 })
    if (choice === 1) event.preventDefault()
  })
  window.once('ready-to-show', () => {
    if (process.env.KONA_TEST_MODE !== '1') window.show()
  })

  if (devRendererUrl) void window.loadURL(devRendererUrl)
  else void window.loadFile(fileURLToPath(new URL('../renderer/index.html', import.meta.url)))
}

void app.whenReady().then(() => {
  if (!singleInstance) return
  if (process.platform === 'darwin' && process.env.KONA_TEST_MODE !== '1') {
    const devIcon = resolveDevIcon()
    if (devIcon) app.dock?.setIcon(devIcon)
  }
  registerBrowserIPC()
  registerWindowVisibilityIPC()
  const initialSystemLocale = process.env.KONA_LOCALE || app.getSystemLocale() || app.getLocale() || ''
  const initialLocale = readStoredLocaleSync(app.getPath('userData'), initialSystemLocale)
  setSharedLocale(initialLocale)
  void ensureLocaleCatalog(initialLocale).catch(() => {})
  localePreferences = registerLocaleIPC(state => { void syncServiceLocale(state.locale) })
  void localePreferences.get().then(state => syncServiceLocale(state.locale)).catch(() => {})
  currencyPreferences = registerCurrencyIPC()
  appUpdater = registerAppUpdateIPC()
  registerStarPromptIPC()
  registerAgentUsageIPC(usageMonitor!)
  registerImageIPC(service)
  registerFileIPC(service)
  for (const id of ['workbuddy', 'workbuddy-ai'] as const) {
    workbuddyAccounts.set(id, new WorkbuddyAccount(id, new EncryptedCredentialStore(join(app.getPath('userData'), `${id}-account.credentials`), id), url => shell.openExternal(url), () => {
      for (const window of BrowserWindow.getAllWindows()) { window.webContents.send('workbuddy-account:changed'); window.webContents.send('runtime:changed', {}) }
    }))
  }
  for (const action of ['status', 'signin', 'cancel', 'signout']) ipcMain.handle(`workbuddy-account:${action}`, async (event, input: unknown) => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    const id = z.enum(['workbuddy', 'workbuddy-ai']).parse(input), { account, profileId } = await workbuddyProfile(id)
    if (action === 'status') return account.status()
    if (action === 'signin') { await service.call({ method: 'internal.workbuddy-auth', id, ...(profileId ? { profileId } : {}), credential: null }); return account.begin() }
    if (action === 'cancel') return account.cancel()
    await service.call({ method: 'internal.workbuddy-auth', id, ...(profileId ? { profileId } : {}), credential: null })
    await account.forget()
  })
  doubao = new DoubaoConnection(new EncryptedCredentialStore(join(app.getPath('userData'), 'doubao.credentials'), t('豆包')), url => shell.openExternal(url), () => {
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send('doubao:changed')
  })
  const doubaoHandlers: Record<string, (input: unknown) => unknown> = {
    status: () => doubao!.status(), configure: input => doubao!.configure(input), authorize: () => doubao!.authorize(), cancel: () => doubao!.cancelAuthorization(), forget: () => doubao!.forget(),
    sessions: input => doubao!.sessions(z.object({ cursor: z.string().optional() }).parse(input).cursor),
    session: input => doubao!.session(z.object({ id: z.string() }).parse(input).id),
    messages: input => { const p = z.object({ id: z.string(), cursor: z.string().optional() }).parse(input); return doubao!.messages(p.id, p.cursor) },
    create: input => doubao!.create(z.object({ name: z.string() }).parse(input).name),
    send: input => { const p = z.object({ id: z.string(), text: z.string() }).parse(input); return doubao!.send(p.id, p.text) },
    interrupt: input => { const p = z.object({ id: z.string(), messageId: z.string() }).parse(input); return doubao!.interrupt(p.id, p.messageId) },
  }
  for (const [name, handle] of Object.entries(doubaoHandlers)) ipcMain.handle(`doubao:${name}`, (event, input: unknown) => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    try { return handle(input) } catch (error) { if (error instanceof z.ZodError) throw new Error(t('豆包请求参数无效。')); throw error }
  })
  workbuddy = new WorkBuddyConnection(new EncryptedCredentialStore(join(app.getPath('userData'), 'workbuddy.credentials')), url => shell.openExternal(url), () => {
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send('workbuddy:changed')
  })
  const workbuddyHandlers: Record<string, (input: unknown) => unknown> = {
    status: () => workbuddy!.status(), configure: input => workbuddy!.configure(input), authorize: () => workbuddy!.authorize(),
    cancel: () => workbuddy!.cancelAuthorization(), forget: () => workbuddy!.forget(), check: () => workbuddy!.check(),
    messages: input => workbuddy!.messages(input), send: input => workbuddy!.send(input),
  }
  for (const [name, handle] of Object.entries(workbuddyHandlers)) ipcMain.handle(`workbuddy:${name}`, (event, input: unknown) => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    return handle(input)
  })
  ipcMain.handle('runtime:status', event => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    return service.status()
  })
  ipcMain.handle('runtime:reconnect', event => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    return service.reconnect()
  })
  ipcMain.handle('runtime:restart', event => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    return service.forceRestart()
  })
  ipcMain.handle('agent-profile:create', async (event, input: unknown) => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    const value = z.object({ agentId: z.enum(['codex','claude','pi','dsh','zcode','workbuddy','workbuddy-ai']), name: z.string().min(1).max(80), kind: z.enum(['native','api']), endpoint: z.string().max(2000), model: z.string().max(200), apiKey: z.string().max(32768).optional() }).strict().parse(input)
    const { apiKey, ...metadata } = value
    const profile = validateProfile({ ...metadata, id: randomUUID(), createdAt: Date.now() })
    if (profile.kind === 'api') { if (!apiKey) throw new Error(t('请填写 API Key。')); await profileCredentials.update(profile.id, apiKey) }
    try {
      const result = await service.call({ method: 'internal.profile-add', profile })
      await service.call({ method: 'internal.profile-secrets', secrets: await profileCredentials.all() })
      return result
    } catch (error) { throw error }
  })
  ipcMain.handle('agent-profile:remove', async (event, input: unknown) => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    const value = z.object({ id: z.enum(['codex','claude','pi','dsh','zcode','workbuddy','workbuddy-ai']), profileId: z.string().uuid() }).parse(input)
    const workbuddyAccount = isWorkbuddyAgent(value.id) ? (await workbuddyProfile(value.id, value.profileId)).account : null
    await service.call({ method: 'agents.profile-remove', ...value })
    if (workbuddyAccount) { await workbuddyAccount.forget(); workbuddyAccounts.delete(`${value.id}:${value.profileId}`) }
    await profileCredentials.update(value.profileId, null)
  })
  ipcMain.handle('model-provider:api-key', async (event, input: unknown) => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(input)
    const secrets = await providerCredentials.all()
    return { apiKey: secrets[id] ?? '' }
  })
  ipcMain.handle('model-provider:save', async (event, input: unknown) => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    const value = z.object({
      id: z.string().uuid().optional(),
      name: z.string().trim().min(1).max(80),
      presetId: z.string().trim().min(1).max(60).optional(),
      protocol: z.enum(['openai-responses', 'openai-completions', 'anthropic-messages']),
      baseUrl: z.string().trim().min(1).max(2000),
      enabled: z.boolean().optional(),
      apiKey: z.string().max(32768).optional(),
      clearApiKey: z.boolean().optional(),
      targetAgents: z.array(z.enum(['codex', 'claude', 'pi', 'dsh', 'zcode', 'workbuddy', 'workbuddy-ai'])).max(16).optional(),
      defaultModel: z.string().trim().max(200),
      models: z.array(modelProviderModelSchema).max(200),
      modelMapping: claudeModelMappingSchema.optional(),
      customEnv: customEnvSchema.optional(),
      websiteUrl: z.string().trim().max(2000).optional(),
      notes: z.string().trim().max(500).optional(),
    }).strict().parse(input)
    const now = Date.now()
    const id = value.id ?? randomUUID()
    const provider = validateStoredModelProvider({
      id,
      name: value.name,
      ...(value.presetId ? { presetId: value.presetId } : {}),
      protocol: value.protocol,
      baseUrl: value.baseUrl,
      enabled: value.enabled ?? true,
      ...(value.targetAgents !== undefined ? { targetAgents: value.targetAgents } : {}),
      defaultModel: value.defaultModel,
      models: value.models,
      ...(value.modelMapping ? { modelMapping: value.modelMapping } : {}),
      ...(value.customEnv ? { customEnv: value.customEnv } : {}),
      ...(value.websiteUrl ? { websiteUrl: value.websiteUrl } : {}),
      ...(value.notes ? { notes: value.notes } : {}),
      createdAt: now,
      updatedAt: now,
    }, { strict: true })
    const existingSecrets = await providerCredentials.all()
    const trimmedKey = value.apiKey?.trim() ?? ''
    const hasKeyAfterSave = Boolean(trimmedKey) || (Boolean(existingSecrets[id]) && !value.clearApiKey)
    if (!hasKeyAfterSave && !isLocalProviderEndpoint(provider.baseUrl)) {
      throw new Error(t('请填写 API Key。'))
    }
    if (trimmedKey) {
      await providerCredentials.update(id, trimmedKey)
    } else if (value.clearApiKey) {
      await providerCredentials.update(id, null)
    }
    const result = await service.call({ method: 'internal.provider-save', provider })
    await service.call({ method: 'internal.provider-secrets', secrets: await providerCredentials.all() })
    const latest = await service.call({ method: 'providers.list' }) as import('@kona/shared/model-providers').ModelProvider[]
    return latest.find(item => item.id === id) ?? result
  })
  ipcMain.handle('model-provider:remove', async (event, input: unknown) => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(input)
    await service.call({ method: 'providers.remove', id })
    await providerCredentials.update(id, null)
    await service.call({ method: 'internal.provider-secrets', secrets: await providerCredentials.all() })
  })
  const probeProviderInputSchema = z.object({
    id: z.string().uuid().optional(),
    protocol: z.enum(['openai-responses', 'openai-completions', 'anthropic-messages']),
    baseUrl: z.string().trim().min(1).max(2000),
    apiKey: z.string().max(32768).optional(),
    clearApiKey: z.boolean().optional(),
  }).strict()
  const resolveProbeTarget = async (input: unknown) => {
    const value = probeProviderInputSchema.parse(input)
    const draftKey = value.apiKey?.trim() ?? ''
    let resolvedKey: string | undefined
    if (draftKey) resolvedKey = draftKey
    else if (!value.clearApiKey && value.id) {
      const secrets = await providerCredentials.all()
      resolvedKey = secrets[value.id]
    }
    return {
      protocol: value.protocol,
      baseUrl: value.baseUrl,
      ...(resolvedKey ? { apiKey: resolvedKey } : {}),
    }
  }
  ipcMain.handle('model-provider:test', async (event, input: unknown) => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    return service.call({ method: 'internal.provider-test', target: await resolveProbeTarget(input) })
  })
  ipcMain.handle('model-provider:fetch-models', async (event, input: unknown) => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    return service.call({ method: 'internal.provider-fetch-models', target: await resolveProbeTarget(input) })
  })
  const ccSwitchSources = new Map<string, string>()
  ipcMain.handle('model-provider:cc-switch-preview', async (event, input: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (window?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    const pickFile = z.boolean().optional().parse(input) ?? false
    let filePath = defaultCcSwitchDbPath()
    let sourceToken = 'default'
    if (pickFile) {
      const picked = await dialog.showOpenDialog(window, {
        title: t('选择 cc-switch 配置文件'),
        ...(existsSync(dirname(filePath)) ? { defaultPath: dirname(filePath) } : {}),
        properties: ['openFile'],
        filters: [
          { name: t('cc-switch 配置'), extensions: ['db', 'sqlite', 'json'] },
          { name: t('所有文件'), extensions: ['*'] },
        ],
      })
      if (picked.canceled || !picked.filePaths[0]) {
        return { found: false, cancelled: true, sourceToken: '', sourceLabel: '', sourceKind: 'sqlite' as const, candidates: [] }
      }
      filePath = picked.filePaths[0]
      sourceToken = randomUUID()
      ccSwitchSources.set(sourceToken, filePath)
      while (ccSwitchSources.size > 20) {
        const oldest = ccSwitchSources.keys().next().value
        if (oldest) ccSwitchSources.delete(oldest)
      }
    } else if (!existsSync(filePath)) {
      return { found: false, sourceToken: '', sourceLabel: displayCcSwitchPath(filePath), sourceKind: 'sqlite' as const, candidates: [] }
    }
    const existing = await service.call({ method: 'providers.list' }) as ModelProvider[]
    const { sourceKind, providers } = await readCcSwitchProviders(filePath)
    return buildCcSwitchPreview(filePath, sourceToken, sourceKind, providers, existing)
  })
  ipcMain.handle('model-provider:cc-switch-import', async (event, input: unknown) => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    const value = z.object({
      sourceToken: z.string().min(1).max(128),
      selectedKeys: z.array(z.string().min(1).max(200)).min(1).max(200),
      conflictStrategy: z.enum(['skip', 'overwrite', 'copy']),
    }).strict().parse(input)
    const filePath = value.sourceToken === 'default' ? defaultCcSwitchDbPath() : ccSwitchSources.get(value.sourceToken)
    if (!filePath || !existsSync(filePath)) throw new Error(t('导入来源已失效，请重新扫描或选择文件。'))
    const { providers: parsed } = await readCcSwitchProviders(filePath)
    const byKey = new Map(parsed.map(item => [item.sourceKey, item]))
    const existing = await service.call({ method: 'providers.list' }) as ModelProvider[]
    const usedNames = new Set(existing.map(item => `${item.protocol}:${item.name.trim().toLowerCase()}`))
    const existingSecrets = await providerCredentials.all()

    let imported = 0, overwritten = 0, skipped = 0
    const failed: Array<{ name: string; reason: string }> = []
    let secretsChanged = false

    for (const key of new Set(value.selectedKeys)) {
      const item = byKey.get(key)
      if (!item) { skipped++; continue }
      if (!item.importable || !item.protocol) {
        failed.push({ name: item.name, reason: item.skipReason || t('配置不完整，无法导入。') })
        continue
      }
      const match = findMatchingExistingProvider(item, existing)
      if (match && value.conflictStrategy === 'skip') { skipped++; continue }

      let targetId: string = randomUUID()
      let targetName = item.name
      let isOverwrite = false
      if (match && value.conflictStrategy === 'overwrite') {
        targetId = match.id
        isOverwrite = true
      } else if (match && value.conflictStrategy === 'copy') {
        let suffix = 2
        while (usedNames.has(`${item.protocol}:${targetName.trim().toLowerCase()}`)) {
          targetName = `${item.name.slice(0, 72)} (${suffix++})`
        }
      }

      try {
        const now = Date.now()
        const provider = validateStoredModelProvider({
          id: targetId,
          name: targetName,
          protocol: item.protocol,
          baseUrl: item.baseUrl,
          enabled: true,
          targetAgents: item.targetAgents,
          defaultModel: item.defaultModel,
          models: item.models,
          ...(item.modelMapping ? { modelMapping: item.modelMapping } : {}),
          ...(item.customEnv ? { customEnv: item.customEnv } : {}),
          ...(item.websiteUrl ? { websiteUrl: item.websiteUrl } : {}),
          ...(item.notes ? { notes: item.notes } : {}),
          createdAt: now,
          updatedAt: now,
        }, { strict: true })
        if (!item.apiKey && !existingSecrets[targetId] && !isLocalProviderEndpoint(provider.baseUrl)) {
          throw new Error(t('缺少 API Key。'))
        }
        if (item.apiKey) {
          await providerCredentials.update(targetId, item.apiKey)
          secretsChanged = true
        }
        const saved = await service.call({ method: 'internal.provider-save', provider }) as ModelProvider
        usedNames.add(`${saved.protocol}:${saved.name.trim().toLowerCase()}`)
        const idx = existing.findIndex(p => p.id === saved.id)
        if (idx >= 0) existing[idx] = saved
        else existing.push(saved)
        if (isOverwrite) overwritten++
        else imported++
      } catch (cause) {
        failed.push({
          name: item.name,
          reason: cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('导入失败。'),
        })
      }
    }
    if (secretsChanged) {
      await service.call({ method: 'internal.provider-secrets', secrets: await providerCredentials.all() })
    }
    return { imported, overwritten, skipped, failed }
  })
  ipcMain.handle('runtime:call', async (event, request: unknown) => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    const value = z.object({ method: z.string() }).passthrough().parse(request)
    if (value.method.startsWith('internal.')) throw new Error('Invalid renderer method')
    try {
      const result = await callRuntimeRequest(value, { service, credentials: profileCredentials, providerCredentials, attachWorkbuddy: attachWorkbuddyAccount })
      if (value.method === 'snapshot') { const snapshot = result as Snapshot; return { ...snapshot, agents: await withAccountStatus(snapshot.agents) } }
      if (['agents.refresh', 'agents.configure'].includes(value.method)) return withAccountStatus(result as AgentInfo[])
      return result
    } catch (error) {
      if (error instanceof RuntimeUpdateRequiredError) return { konaRuntimeDeferred: true, message: error.message } satisfies RuntimeCallDeferred
      throw error
    }
  })
  ipcMain.handle('link:open', async (event, input: unknown) => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    const url = new URL(z.string().max(8192).parse(input))
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error(t('仅支持普通 HTTP／HTTPS 链接。'))
    await shell.openExternal(url.href)
  })
  ipcMain.handle('app:open-data-dir', async event => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    await shell.openPath(app.getPath('userData'))
  })
  ipcMain.handle('app:git-environment', async event => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    const sep = process.platform === 'win32' ? ';' : ':'
    const extra = process.platform === 'darwin' ? ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'] : process.platform === 'linux' ? ['/usr/local/bin', '/usr/bin'] : []
    const envPath = [...new Set([...(process.env.PATH ?? '').split(sep).filter(Boolean), ...extra])].join(sep)
    const run = (cmd: string, args: string[]) => new Promise<string | null>(resolve => {
      execFile(cmd, args, { env: { ...process.env, PATH: envPath }, timeout: 3000, windowsHide: true }, (error, stdout) => {
        resolve(error ? null : stdout.trim())
      })
    })
    const [rawVersion, rawPath] = await Promise.all([
      run('git', ['--version']),
      run(process.platform === 'win32' ? 'where' : 'which', ['git']),
    ])
    if (!rawVersion) return { installed: false, version: null, path: null, canInstallClt: process.platform === 'darwin' }
    const version = rawVersion.match(/git version\s+([0-9]+(?:\.[0-9]+)*)/i)?.[1] ?? rawVersion.replace(/^git version\s+/i, '').trim()
    const resolvedPath = rawPath?.split(/\r?\n/).map(line => line.trim()).find(Boolean) ?? null
    return { installed: true, version: version || null, path: resolvedPath, canInstallClt: false }
  })
  ipcMain.handle('app:install-git-clt', async event => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    if (process.platform !== 'darwin') return { ok: false, message: t('仅 macOS 支持系统命令行工具一键安装，请通过官网下载 Git。') }
    return await new Promise<{ ok: boolean; message: string }>(resolve => {
      execFile('/usr/bin/xcode-select', ['--install'], { timeout: 5000 }, (error, _stdout, stderr) => {
        const text = `${error?.message ?? ''} ${stderr ?? ''}`
        if (!error) {
          resolve({ ok: true, message: t('已唤起系统命令行工具安装向导，安装完成后点击「重新检测」即可。') })
          return
        }
        if (/already installed/i.test(text)) {
          resolve({ ok: true, message: t('命令行工具已安装，请点击「重新检测」刷新状态。') })
          return
        }
        resolve({ ok: false, message: t('无法唤起系统安装向导，请通过「下载 Git」前往官网安装。') })
      })
    })
  })
  app.on('will-quit', () => applyKeepAwake(false))
  ipcMain.handle('agent:choose-executable', async (event): Promise<string | null> => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window || window.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    const result = await dialog.showOpenDialog(window, { title: t('选择 Agent 可执行程序'), properties: ['openFile', 'showHiddenFiles'] })
    return result.canceled ? null : result.filePaths[0] ?? null
  })
  ipcMain.handle('project:choose', async (event): Promise<string | null> => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window || window.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    const result = await dialog.showOpenDialog(window, {
      title: t('选择项目'),
      properties: ['openDirectory'],
    })
    return result.canceled ? null : result.filePaths[0] ?? null
  })
  ipcMain.handle('artifact:save', async (event, input: unknown): Promise<boolean> => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window || window.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    const request = z.discriminatedUnion('kind', [z.object({kind:z.literal('run'),id:z.string().min(1).max(500),runId:z.string().uuid(),path:z.string().min(1).max(4096)}),z.object({kind:z.literal('task'),id:z.string().min(1).max(500),receiptId:z.string().uuid(),path:z.string().min(1).max(4096)})]).parse(input)
    const result = z.object({ path: z.string().min(1).max(4096), data: z.string().max(45 * 1024 * 1024) }).parse(await service.call({ ...request, method: request.kind === 'run' ? 'runs.artifact-data' : 'tasks.artifact-data' }))
    const bytes = Buffer.from(result.data, 'base64')
    if (bytes.length > 32 * 1024 * 1024 || bytes.toString('base64') !== result.data) throw new Error(t('文件快照数据无效。'))
    const choice = await dialog.showSaveDialog(window, { title: t('保存运行产物副本'), defaultPath: basename(result.path), properties: ['showOverwriteConfirmation'] })
    if (choice.canceled || !choice.filePath) return false
    const parent = await realpath(dirname(choice.filePath)), target = join(parent, basename(choice.filePath))
    const snapshot = await service.call({method:'snapshot'}) as Snapshot
    const roots = new Set([...snapshot.projects.map(p=>p.path),...snapshot.sessions.map(s=>s.cwd),app.getPath('userData')])
    for (const root of roots) {
      let canonical: string
      try { canonical = await realpath(root) } catch { continue }
      const rel = relative(canonical,target)
      if (!rel || rel !== '..' && !rel.startsWith('../') && !rel.startsWith('..\\') && !isAbsolute(rel)) throw new Error(t('副本请保存到工作目录和 Kona 数据目录之外。'))
    }
    await writeFileCopy(parent, target, bytes)
    return true
  })
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('second-instance', () => { const window = BrowserWindow.getAllWindows()[0]; if (window) { window.show(); window.focus() } })
app.on('will-quit', () => { appUpdater?.close(); currencyPreferences?.close(); usageMonitor?.close(); service.disconnect(); workbuddy?.close(); doubao?.close(); for (const account of workbuddyAccounts.values()) account.close() })

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
