import { t } from '@kona/shared/i18n'
import { randomUUID } from 'node:crypto'
import type { AgentId, AgentModelCheck } from '@kona/shared/protocol'
import { createDriver } from './factory'
import type { Driver, DriverEvent, Launch } from './driver'

export async function checkDefaultModel(id: AgentId, launch: Launch, signal: AbortSignal, timeoutMs = 45000): Promise<AgentModelCheck> {
  const marker = `KONA_CHECK_${randomUUID().replaceAll('-', '')}`
  let driver: Driver | undefined, ready = false, timedOut = false, interaction = false, oversized = false
  const output = new Map<string, string>()
  const abort = () => driver?.dispose()
  const timer = setTimeout(() => { timedOut = true; abort() }, timeoutMs)
  signal.addEventListener('abort', abort, { once: true })
  const result = (status: AgentModelCheck['status'], detail: string): AgentModelCheck => ({ status, detail, checkedAt: Date.now() })
  try {
    if (signal.aborted) return result('cancelled', t('模型验证已取消。'))
    driver = createDriver(id, { ...launch, nativeId: null, probe: true }, (event: DriverEvent) => {
      if (event.type !== 'item') return
      const item = event.item
      if (item.state === 'pending' || item.kind === 'tool') {
        interaction = true
        // Do not answer vendor questions or authorize a tool during connectivity checks.
        queueMicrotask(abort)
      }
      if (item.kind === 'assistant') {
        if (output.size >= 100 && !output.has(item.key) || item.text.length > 20000) { oversized = true; queueMicrotask(abort); return }
        output.set(item.key, item.text)
      }
    })
    await driver.ready(); ready = true
    if (signal.aborted || timedOut) throw new Error('Check cancelled')
    await driver.prompt(`This is a connection check. Reply with exactly ${marker} and nothing else. Do not call tools, read files, run commands, or ask questions.`)
    if (signal.aborted) return result('cancelled', t('模型验证已取消。'))
    if (timedOut) return result('failed', t('模型验证超时，请检查该 Agent 的网络、登录与额度。'))
    if (interaction) return result('failed', t('Agent 请求了工具或补充信息，验证已停止，请在原客户端检查配置。'))
    if (oversized || [...output.values()].join('').trim() !== marker) return result('failed', t('模型没有返回预期测试回复，本次未通过。'))
    return result('passed', t('默认模型已完成一次测试回复；不代表所有工具或其他模型均可用。'))
  } catch (error) {
    if (signal.aborted) return result('cancelled', t('模型验证已取消。'))
    if (timedOut) return result('failed', t('模型验证超时，请检查该 Agent 的网络、登录与额度。'))
    if (interaction) return result('failed', t('Agent 请求了工具或补充信息，验证已停止，请在原客户端检查配置。'))
    if (ready && id === 'zcode' && error instanceof Error) {
      const msg = error.message.trim()
      if (msg.includes('Select a model before continuing') || msg.includes('ZCode 桌面端内置 CLI') || msg.includes('API Key')) {
        return result('failed', msg.includes('Select a model before continuing')
          ? t('ZCode 未返回可用模型。ZCode 桌面端内置 CLI 不会向外部协议暴露账号登录模型；请在「模型供应商」中为 ZCode 绑定 API Key，或在 ZCode 中配置 API Key 供应商。')
          : msg)
      }
    }
    return result('failed', ready ? t('模型调用未完成，请检查该 Agent 的登录、网络与额度。') : t('协议初始化未完成，请先检查连接与执行路径。'))
  } finally {
    clearTimeout(timer); signal.removeEventListener('abort', abort)
    driver?.dispose(); await driver?.process.closed
    output.clear()
  }
}
