import { attachWindowVisibility, registerWindowVisibilityIPC } from './window-visibility'
import { attachWindowShortcuts } from './window-shortcuts'
import { registerCurrencyIPC } from './currency-ipc'
import type { CurrencyPreferences } from './currency'
import { AgentProfileCredentials } from './agent-profile-credentials'
import { callRuntimeRequest } from './runtime-request'
import { validateProfile } from '../service/agent-profiles'
import { existsSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { realpath } from 'node:fs/promises'
import { registerImageIPC } from './image-ipc'
import { writeFileCopy } from './file-copy'
import { randomUUID } from 'node:crypto'
import { app, BrowserWindow, dialog, ipcMain, powerSaveBlocker, shell } from 'electron'
import { attachBrowser, registerBrowserIPC } from './browser'
import { fileURLToPath } from 'node:url'
import { basename, dirname, isAbsolute, join, relative } from 'node:path'
import { ServiceClient } from './service-client'
import { RuntimeUpdateRequiredError, type RuntimeCallDeferred } from '../shared/runtime'
import { attachAgentUsage, createAgentUsageMonitor, registerAgentUsageIPC } from './agent-usage-ipc'
import type { AgentUsageMonitor } from './agent-usage-monitor'
import { WorkBuddyConnection } from './workbuddy'
import { EncryptedCredentialStore } from './credential-store'
import { DoubaoConnection } from './doubao'
import { z } from 'zod'
import { WorkbuddyAccount } from './workbuddy-account'
import { isWorkbuddyAgent } from '../shared/workbuddy-runtime'
import type { WorkbuddyAgent } from '../shared/workbuddy-account'
import type { AgentInfo, Snapshot } from '../shared/protocol'

app.setName('Kona')
if (process.env.KONA_HOME) app.setPath('userData', process.env.KONA_HOME)
else if (!app.isPackaged && process.env.KONA_DEV_PORT) app.setPath('userData', join(app.getPath('appData'), 'Kona-dev-' + process.env.KONA_DEV_PORT))
const singleInstance = app.requestSingleInstanceLock()
if (!singleInstance) app.quit()
let usageMonitor: AgentUsageMonitor | undefined
let currencyPreferences: CurrencyPreferences | undefined
let keepAwakeBlockerId: number | null = null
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
}, {
  onTerminalData: event => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('terminal:data', event)
    }
  },
})
usageMonitor = createAgentUsageMonitor(service, async target => {
  if (isWorkbuddyAgent(target.agentId)) {
    const bound = target.sessionId ? ((await service.call({ method: 'sessions.get', id: target.sessionId })) as import('../shared/protocol').SessionDetail).session.profileId ?? '' : undefined
    try { await attachWorkbuddyAccount(target.agentId, bound) } catch {}
    return
  }
  const profiles = await service.call({ method: 'agents.profiles', id: 'dsh' }) as import('../shared/agent-profiles').AgentProfileView
  const selected = target.sessionId ? ((await service.call({ method: 'sessions.get', id: target.sessionId })) as import('../shared/protocol').SessionDetail).session.profileId ?? '' : profiles.selectedId
  if (profiles.profiles.some(profile => profile.id === selected && profile.kind === 'api')) await service.call({ method: 'internal.profile-secrets', secrets: await profileCredentials.all() })
})
let workbuddy: WorkBuddyConnection | undefined
let doubao: DoubaoConnection | undefined
const profileCredentials = new AgentProfileCredentials(new EncryptedCredentialStore(join(app.getPath('userData'), 'agent-profiles.credentials'), '模型服务'))
const workbuddyAccounts = new Map<string, WorkbuddyAccount>()
async function workbuddyProfile(id: WorkbuddyAgent, profileId?: string) {
  const listing = await service.call({ method: 'agents.profiles', id }) as import('../shared/agent-profiles').AgentProfileView
  const selected = profileId ?? listing.selectedId
  if (selected && !listing.profiles.some(profile => profile.id === selected && profile.kind === 'native')) throw new Error('WorkBuddy 账号配置无效。')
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
  const { account, profileId } = await workbuddyProfile(id, boundProfile)
  const auth = await account.credential()
  await service.call({ method: 'internal.workbuddy-auth', id, ...(profileId ? { profileId } : {}), credential: { access: auth.access, expiresAt: auth.expiresAt, uid: auth.uid, domain: auth.domain, enterpriseId: auth.enterpriseId } })
}
async function withAccountStatus(agents: AgentInfo[]): Promise<AgentInfo[]> {
  if (service.status().state !== 'connected') return agents
  return Promise.all(agents.map(async agent => {
    if (!isWorkbuddyAgent(agent.id)) return agent
    try { const status = await (await workbuddyProfile(agent.id, agent.selectedProfile?.id ?? '')).account.status(); return { ...agent, accountConnected: status.signedIn && !status.signingIn } }
    catch { return { ...agent, accountConnected: false, detail: '账号文件无法读取，请在账号入口检查或移除本机登录。' } }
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
  window.webContents.ipc.on('window:vibrancy', (event, enabled: unknown) => {
    if (event.senderFrame !== window.webContents.mainFrame) return
    if (process.platform !== 'darwin' || process.env.KONA_TEST_MODE === '1') return
    window.setVibrancy(enabled === true ? 'sidebar' : null)
  })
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
    const choice = dialog.showMessageBoxSync(window, { type: 'warning', title: '有未保存的文件', message: '文件修改尚未保存，仍要关闭窗口吗？', detail: '关闭后将丢弃当前窗口中的文件草稿。', buttons: ['继续编辑', '丢弃并关闭'], defaultId: 0, cancelId: 0 })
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
  currencyPreferences = registerCurrencyIPC()
  registerAgentUsageIPC(usageMonitor!)
  registerImageIPC(service)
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
  doubao = new DoubaoConnection(new EncryptedCredentialStore(join(app.getPath('userData'), 'doubao.credentials'), '豆包'), url => shell.openExternal(url), () => {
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
    try { return handle(input) } catch (error) { if (error instanceof z.ZodError) throw new Error('豆包请求参数无效。'); throw error }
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
    const value = z.object({ agentId: z.enum(['codex','claude','pi','dsh','workbuddy','workbuddy-ai']), name: z.string().min(1).max(80), kind: z.enum(['native','api']), endpoint: z.string().max(2000), model: z.string().max(200), apiKey: z.string().max(32768).optional() }).strict().parse(input)
    const { apiKey, ...metadata } = value
    const profile = validateProfile({ ...metadata, id: randomUUID(), createdAt: Date.now() })
    if (profile.kind === 'api') { if (!apiKey) throw new Error('请填写 API Key。'); await profileCredentials.update(profile.id, apiKey) }
    try {
      const result = await service.call({ method: 'internal.profile-add', profile })
      await service.call({ method: 'internal.profile-secrets', secrets: await profileCredentials.all() })
      return result
    } catch (error) { throw error }
  })
  ipcMain.handle('agent-profile:remove', async (event, input: unknown) => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    const value = z.object({ id: z.enum(['codex','claude','pi','dsh','workbuddy','workbuddy-ai']), profileId: z.string().uuid() }).parse(input)
    const workbuddyAccount = isWorkbuddyAgent(value.id) ? (await workbuddyProfile(value.id, value.profileId)).account : null
    await service.call({ method: 'agents.profile-remove', ...value })
    if (workbuddyAccount) { await workbuddyAccount.forget(); workbuddyAccounts.delete(`${value.id}:${value.profileId}`) }
    await profileCredentials.update(value.profileId, null)
  })
  ipcMain.handle('runtime:call', async (event, request: unknown) => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    const value = z.object({ method: z.string() }).passthrough().parse(request)
    if (value.method.startsWith('internal.')) throw new Error('Invalid renderer method')
    try {
      const result = await callRuntimeRequest(value, { service, credentials: profileCredentials, attachWorkbuddy: attachWorkbuddyAccount })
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
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('仅支持普通 HTTP／HTTPS 链接。')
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
    if (process.platform !== 'darwin') return { ok: false, message: '仅 macOS 支持系统命令行工具一键安装，请通过官网下载 Git。' }
    return await new Promise<{ ok: boolean; message: string }>(resolve => {
      execFile('/usr/bin/xcode-select', ['--install'], { timeout: 5000 }, (error, _stdout, stderr) => {
        const text = `${error?.message ?? ''} ${stderr ?? ''}`
        if (!error) {
          resolve({ ok: true, message: '已唤起系统命令行工具安装向导，安装完成后点击「重新检测」即可。' })
          return
        }
        if (/already installed/i.test(text)) {
          resolve({ ok: true, message: '命令行工具已安装，请点击「重新检测」刷新状态。' })
          return
        }
        resolve({ ok: false, message: '无法唤起系统安装向导，请通过「下载 Git」前往官网安装。' })
      })
    })
  })
  app.on('will-quit', () => applyKeepAwake(false))
  ipcMain.handle('agent:choose-executable', async (event): Promise<string | null> => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window || window.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    const result = await dialog.showOpenDialog(window, { title: '选择 Agent 可执行程序', properties: ['openFile', 'showHiddenFiles'] })
    return result.canceled ? null : result.filePaths[0] ?? null
  })
  ipcMain.handle('project:choose', async (event): Promise<string | null> => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window || window.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    const result = await dialog.showOpenDialog(window, {
      title: '选择项目',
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
    if (bytes.length > 32 * 1024 * 1024 || bytes.toString('base64') !== result.data) throw new Error('文件快照数据无效。')
    const choice = await dialog.showSaveDialog(window, { title: '保存运行产物副本', defaultPath: basename(result.path), properties: ['showOverwriteConfirmation'] })
    if (choice.canceled || !choice.filePath) return false
    const parent = await realpath(dirname(choice.filePath)), target = join(parent, basename(choice.filePath))
    const snapshot = await service.call({method:'snapshot'}) as Snapshot
    const roots = new Set([...snapshot.projects.map(p=>p.path),...snapshot.sessions.map(s=>s.cwd),app.getPath('userData')])
    for (const root of roots) {
      let canonical: string
      try { canonical = await realpath(root) } catch { continue }
      const rel = relative(canonical,target)
      if (!rel || rel !== '..' && !rel.startsWith('../') && !rel.startsWith('..\\') && !isAbsolute(rel)) throw new Error('副本请保存到工作目录和 Kona 数据目录之外。')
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
app.on('will-quit', () => { currencyPreferences?.close(); usageMonitor?.close(); service.disconnect(); workbuddy?.close(); doubao?.close(); for (const account of workbuddyAccounts.values()) account.close() })

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
