import { t } from '@kona/shared/i18n'
import type { ChatItem, PermissionAnswer, Session } from '@kona/shared/protocol'
import type { NativeTurnControl } from '@kona/shared/native-history'
import { CodexDriver } from './agents/codex'
import { activeCodexTurn, CodexControlConnection, codexControlSocket, initializeCodex } from './agents/codex-control'

type AttachedTurn = {
  turnId: string
  driver?: CodexDriver
  ready: boolean
  stopping: boolean
  items: Map<string, ChatItem>
}

export class CodexTurnControls {
  private turns = new Map<string, AttachedTurn>()
  private closing = false

  constructor(private changed: (id: string) => void) {}

  has(id: string): boolean { return this.turns.has(id) }
  ids(): string[] { return [...this.turns.keys()] }

  view(id: string): NativeTurnControl | undefined {
    const turn = this.turns.get(id)
    if (!turn?.ready) return
    return { turnId: turn.turnId, stopping: turn.stopping, items: [...turn.items.values()] }
  }

  async available(session: Session, env: NodeJS.ProcessEnv): Promise<string | undefined> {
    const nativeId = session.nativeId
    if (!nativeId || this.closing || this.has(session.id)) return
    const socket = await codexControlSocket(session.cwd, env)
    if (!socket || this.closing || this.has(session.id)) return
    const connection = new CodexControlConnection(socket)
    try {
      await initializeCodex(connection)
      return (await activeCodexTurn(connection, nativeId, session.cwd))?.id
    } catch { return undefined }
    finally { connection.kill() }
  }

  async takeOver(session: Session, turnId: string, command: string, env: NodeJS.ProcessEnv): Promise<void> {
    const existing = this.turns.get(session.id)
    if (existing?.ready && existing.turnId === turnId) return
    if (existing) throw new Error(t('当前会话已经有接手请求。'))
    const nativeId = session.nativeId
    if (!nativeId || this.closing) throw new Error(t('当前会话无法接手。'))
    const turn: AttachedTurn = { turnId, ready: false, stopping: false, items: new Map() }
    this.turns.set(session.id, turn)
    const current = () => this.turns.get(session.id) === turn
    try {
      const socket = await codexControlSocket(session.cwd, env)
      if (!socket || !current()) throw new Error(t('当前会话无法连接原 Codex App Server。'))
      const driver = new CodexDriver({ command, cwd: session.cwd, nativeId, model: '', env }, event => {
        if (!current() || event.type !== 'item' || event.item.turnId !== turnId) return
        const { key, approvalTarget: _target, ...item } = event.item
        const nativeItemId = item.nativeItemId ?? key
        turn.items.set(key, { ...item, nativeItemId, id: `native:${turnId}:${nativeItemId}`, sessionId: item.requestId ? session.id : nativeId, runId: turnId,
          createdAt: turn.items.get(key)?.createdAt ?? item.timing?.startedAt ?? Date.now() })
        if (turn.ready) this.changed(session.id)
      }, new CodexControlConnection(socket))
      turn.driver = driver
      const { done } = await driver.attachTurn(turnId)
      if (!current()) throw new Error(t('接手已取消。'))
      turn.ready = true
      this.changed(session.id)
      const finish = () => { if (current()) this.detach(session.id) }
      void done.then(finish, finish)
    } catch (error) {
      if (current()) this.detach(session.id)
      throw error
    }
  }

  answer(input: PermissionAnswer, privateInput: boolean): void | Promise<void> {
    const turn = this.turns.get(input.sessionId)
    const item = [...(turn?.items.values() ?? [])].find(entry => entry.requestId === input.requestId && entry.state === 'pending')
    if (!turn?.ready || turn.stopping || !turn.driver || !item) throw new Error(t('请求已过期或已处理。'))
    if (!privateInput && item.questions?.some(question => question.secret)) throw new Error(t('此窗口不支持私密输入，请使用新版 Kona 回答。'))
    return turn.driver.answer(input)
  }

  async stop(id: string, turnId: string): Promise<void> {
    const turn = this.turns.get(id)
    if (!turn?.ready || turn.turnId !== turnId || !turn.driver) throw new Error(t('原轮次已结束或已断开。'))
    if (turn.stopping) return
    turn.stopping = true
    this.changed(id)
    try { await turn.driver.stop() }
    catch (error) {
      if (this.turns.get(id) === turn) { turn.stopping = false; this.changed(id) }
      throw error
    }
  }

  detach(id: string): void {
    const turn = this.turns.get(id)
    if (!turn) return
    this.turns.delete(id)
    turn.driver?.dispose()
    if (!this.closing) this.changed(id)
  }

  async close(): Promise<void> {
    this.closing = true
    const closed = [...this.turns.values()].flatMap(turn => turn.driver ? [turn.driver.process.closed] : [])
    for (const id of this.turns.keys()) this.detach(id)
    await Promise.all(closed)
  }
}
