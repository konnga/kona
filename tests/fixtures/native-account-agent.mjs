#!/usr/bin/env node
import { createInterface } from 'node:readline'
import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
const home = process.env.KONA_ACCOUNT_FIXTURE_HOME
const file = join(home, 'account'), mode = () => { try { return readFileSync(join(home, 'mode'), 'utf8') } catch { return '' } }
if (process.argv.includes('--version')) { console.log('account-fixture 1'); process.exit(0) }
appendFileSync(join(home, 'calls'), JSON.stringify(process.argv.slice(2)) + '\n')
if (process.argv.includes('status')) { if (mode() === 'read-hold') { process.stdin.resume(); await new Promise(() => {}) }; console.log(JSON.stringify({ loggedIn: existsSync(file), authMethod: 'oauth_token', email: 'PRIVATE_EMAIL' }, null, 2)); process.exit(existsSync(file) ? 0 : 1) }
if (process.argv.includes('login')) {
  if (mode() === 'hold') { process.stdin.resume(); await new Promise(() => {}) }
  writeFileSync(file, 'private-credential'); process.exit(0)
}
const send = frame => process.stdout.write(JSON.stringify(frame) + '\n')
let timer, turn = 0
for await (const line of createInterface({ input: process.stdin })) {
  const frame = JSON.parse(line), p = frame.params ?? {}, reply = result => send({ id: frame.id, result })
  appendFileSync(join(home, 'calls'), JSON.stringify({ method: frame.method }) + '\n')
  if (frame.method === 'initialize') reply({})
  else if (frame.method === 'account/read') { if (mode() !== 'read-hold') reply({ requiresOpenaiAuth: true, account: existsSync(file) ? { type: 'chatgpt', email: 'PRIVATE_EMAIL', planType: 'plus' } : null }) }
  else if (frame.method === 'account/login/start') {
    reply({ type: 'chatgpt', loginId: 'one', authUrl: mode() === 'bad-url' ? 'https://attacker.invalid/login' : 'https://auth.openai.com/oauth/authorize?state=fixture' })
    if (mode() !== 'hold') timer = setTimeout(() => { writeFileSync(file, 'private-credential'); send({ method: 'account/login/completed', params: { loginId: 'one', success: true } }) }, 150)
  } else if (frame.method === 'account/login/cancel') { clearTimeout(timer); reply({ status: 'canceled' }) }
  else if (frame.method === 'thread/list') reply({ data: [], nextCursor: null })
  else if (frame.method === 'thread/start' || frame.method === 'thread/resume') reply({ thread: { id: 'fixture-thread' } })
  else if (frame.method === 'model/list') reply({ data: [{ id: 'fixture-model', model: 'fixture-model', displayName: 'Fixture model' }], nextCursor: null })
  else if (frame.method === 'turn/start') {
    const id = 'turn-' + (++turn), text = p.input?.[0]?.text ?? ''
    reply({ turn: { id, status: 'inProgress' } })
    send({ method: 'item/completed', params: { threadId: 'fixture-thread', turnId: id, item: { id: 'answer', type: 'agentMessage', text: text.match(/KONA_CHECK_[a-f0-9]+/)?.[0] ?? 'SETUP_TASK_DONE' } } })
    send({ method: 'turn/completed', params: { threadId: 'fixture-thread', turn: { id, status: 'completed' } } })
  }
}
