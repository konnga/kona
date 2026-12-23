import { BrowserWindow, ipcMain } from 'electron'
import { z } from 'zod'
import type { ServiceClient } from './service-client'
import type { AgentUsage, AgentUsageTarget } from '@kona/shared/agent-usage'
import { AGENT_IDS } from '@kona/shared/protocol'
import { isWorkbuddyAgent } from '@kona/shared/workbuddy-runtime'
import { AgentUsageMonitor } from './agent-usage-monitor'

const subscription = z.object({ id: z.string().min(1).max(100), targets: z.array(z.object({ agentId: z.enum(AGENT_IDS), sessionId: z.string().min(1).max(500).optional() }).strict()).max(AGENT_IDS.length) }).strict().refine(value => new Set(value.targets.map(target => target.agentId)).size === value.targets.length)
export function createAgentUsageMonitor(service: ServiceClient, beforeBalanceRead?: (target: AgentUsageTarget) => Promise<void>) {
  return new AgentUsageMonitor(async (target, mode) => {
    if ((target.agentId === 'dsh' || isWorkbuddyAgent(target.agentId)) && mode !== 'cached') await beforeBalanceRead?.(target)
    return await service.call({ method: 'agents.usage', id: target.agentId, sessionId: target.sessionId, ...(mode === 'manual' ? { refresh: true } : { mode }) }) as AgentUsage
  }, () => service.status().state === 'connected')
}
export function attachAgentUsage(window: BrowserWindow, monitor: AgentUsageMonitor) {
  monitor.attach(window.id, {
    active: () => !window.isDestroyed() && window.isVisible() && !window.isMinimized() && window.isFocused(),
    send: update => { if (!window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('agent-usage:changed', update) },
  })
  const activate = () => monitor.activate(window.id)
  window.on('focus', activate); window.on('show', activate); window.on('restore', activate)
  window.webContents.on('did-start-navigation', (_event, _url, isInPlace, isMainFrame) => { if (isMainFrame && !isInPlace) monitor.unwatch(window.id) })
  window.once('closed', () => monitor.detach(window.id))
}
export function registerAgentUsageIPC(monitor: AgentUsageMonitor) {
  const caller = (event: Electron.IpcMainInvokeEvent) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window || window.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    return window.id
  }
  ipcMain.handle('agent-usage:watch', (event, input: unknown) => monitor.watch(caller(event), subscription.parse(input)))
  ipcMain.handle('agent-usage:unwatch', (event, input: unknown) => monitor.unwatch(caller(event), z.string().min(1).max(100).parse(input)))
  ipcMain.handle('agent-usage:read', (event, input: unknown) => {
    const parsed = z.object({ id: z.string().min(1).max(40), sessionId: z.string().min(1).max(500).optional(), refresh: z.boolean().optional() }).parse(input)
    const target = subscription.parse({ id: 'manual', targets: [{ agentId: parsed.id, ...(parsed.sessionId ? { sessionId: parsed.sessionId } : {}) }] }).targets[0]!
    return monitor.request(caller(event), target, parsed.refresh === true)
  })
}
