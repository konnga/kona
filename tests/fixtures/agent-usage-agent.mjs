#!/usr/bin/env node
// Synthetic quota protocol fixture. Never evidence of a real provider integration.
import { createInterface } from 'node:readline'
import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
const home = process.env.KONA_USAGE_FIXTURE_HOME
const mode = () => { try { return readFileSync(join(home, 'mode'), 'utf8') } catch { return '' } }
const log = value => appendFileSync(join(home, 'calls'), JSON.stringify(value) + '\n')
const send = value => process.stdout.write(JSON.stringify(value) + '\n')
if (process.argv.includes('--version')) { console.log(mode() === 'old-version' ? '1.1.10' : '1.5.25'); process.exit(0) }
log({ args: process.argv.slice(2), updaterDisabled: process.env.AGY_CLI_DISABLE_AUTO_UPDATE === 'true' })
if (process.argv.includes('/usage')) {
  if (mode() === 'login') { console.error('Authentication required. Please visit the URL PRIVATE_LOGIN_URL'); process.stdin.resume(); await new Promise(() => {}) }
  if (mode() === 'limited') { console.error('HTTP 429 retry-after: 120 PRIVATE_DIAGNOSTIC'); process.exit(1) }
  if (mode() === 'hold') { process.stdin.resume(); await new Promise(() => {}) }
  if (mode() === 'prompt') send({ status: 'SUCCESS', num_turns: 1, result: 'PRIVATE_MODEL_REPLY' })
  else send({ status: 'SUCCESS', num_turns: 0, command: { name: 'usage', data: { groups: [{ name: 'Gemini Models', buckets: [{ id: 'gemini-5h', window: '5h', remaining_fraction: 0.87, reset_time: '2027-01-01T08:00:00Z' }, { id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.66, reset_time: '2027-01-06T08:00:00Z' }] }, { name: 'Claude/GPT', buckets: [{ id: '3p-5h', window: '5h', remaining_fraction: 0.4, reset_time: '2027-01-01T08:00:00Z' }, { id: '3p-weekly', window: 'weekly', remaining_fraction: 0.2, reset_time: '2027-01-06T08:00:00Z' }] }] } } })
  process.exit(0)
}
for await (const line of createInterface({ input: process.stdin })) {
  const frame = JSON.parse(line), reply = result => send({ id: frame.id, result })
  log({ method: frame.method })
  if (frame.method === 'initialize') reply({})
  else if (frame.method === 'account/read') {
    if (mode() === 'hold') continue
    reply(mode() === 'api' ? { requiresOpenaiAuth: false, account: { type: 'apiKey' } } : mode() === 'signed-out' ? { requiresOpenaiAuth: true, account: null } : { requiresOpenaiAuth: true, account: { type: 'chatgpt', email: 'PRIVATE_ACCOUNT_EMAIL' } })
  } else if (frame.method === 'account/rateLimits/read') reply({ rateLimits: { primary: { usedPercent: 12, windowDurationMins: 300, resetsAt: 1798790400 }, secondary: { usedPercent: 34, windowDurationMins: 10080, resetsAt: 1799222400 } }, privateCredential: 'PRIVATE_CREDENTIAL' })
  else if (frame.id !== undefined) send({ id: frame.id, error: { code: -32601, message: 'Fixture supports read-only quota methods' } })
}
