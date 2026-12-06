// Synthetic histories written by the real DSH Session/persistence services in a
// temporary DSH_HOME. This fixture never calls a model or touches user history.
import { createInterface } from 'node:readline'
import { join } from 'node:path'
export const name = 'kona-dsh-history-seed'
export const inject = ['sessions', 'sessionPersistence', 'sessionQuery']
export function apply(ctx) {
  const input = createInterface({ input: process.stdin })
  input.on('line', async line => {
    let id = ''
    try {
      const frame = JSON.parse(line); id = frame.id
      if (frame.method !== 'seed') throw new Error('Unexpected fixture request')
      await ctx.get('loader')?.await()
      const append = (session, text, n) => session.append('user/message', { id: `${session.id}-message-${n}`, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] }, { surfaceOp: 'append' })
      const main = ctx.sessions.create('kona-dsh-native', { meta: { cwd: process.cwd() } })
      for (let n = 0; n < 65; n++) append(main, `合成原生记录 ${n}`, n)
      main.append('session/title', { title: 'DeepSeek 原生测试会话', messageSeqs: [], source: { kind: 'user' } })
      const foreign = ctx.sessions.create('kona-dsh-foreign', { meta: { cwd: join(process.cwd(), 'foreign') } }); append(foreign, '其他目录记录', 0)
      const child = ctx.sessions.create('kona-dsh-child', { meta: { cwd: process.cwd(), origin: 'subagent', parentSession: main.id, delegationDepth: 1 } }); append(child, '子 Agent 记录', 0)
      const interrupted = ctx.sessions.create('kona-dsh-interrupted', { meta: { cwd: process.cwd() } }); interrupted.append('turn/start', { turn: 1 }); append(interrupted, '未结束的原生回合', 0)
      for (const session of [main, foreign, child, interrupted]) {
        const writer = await ctx.sessionPersistence.create(session.header)
        await writer.append(session.log); await writer.flush(); await writer.close()
      }
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result: { seeded: 4, location: (await ctx.sessionPersistence.stat(main.id)).location } }) + '\n')
    } catch (error) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { message: error.message } }) + '\n') }
  })
  ctx.on('dispose', () => input.close())
}
