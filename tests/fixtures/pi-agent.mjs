#!/usr/bin/env node
import { createInterface } from 'node:readline'
import { writeFileSync } from 'node:fs'
if (process.argv.includes('--version')) { console.log('1.7.0'); process.exit(0) }
writeFileSync(process.env.KONA_PI_READY, process.env.KONA_PI_NONCE)
const send = value => process.stdout.write(JSON.stringify(value) + '\n')
createInterface({ input: process.stdin }).on('line', line => {
  const request = JSON.parse(line)
  const reply = data => send({ id: request.id, type: 'response', success: true, data })
  if (request.type === 'get_state') reply({ model: { id: 'fixture' }, sessionFile: '/fixture/session.jsonl' })
  else if (request.type === 'prompt') {
    reply({ disposition: request.message === 'handled' ? 'handled' : 'started' })
    if (request.message === 'handled') return
    send({ type: 'message_end', message: { role: 'assistant', errorMessage: 'retryable error', content: [] } })
    send({ type: 'agent_end' })
    setTimeout(() => {
      send({ type: 'message_start' })
      send({ type: 'message_end', message: { role: 'assistant', content: [{ type: 'text', text: 'recovered result' }], stopReason: 'stop' } })
      send({ type: 'agent_end' })
      send({ type: 'agent_settled', aborted: false })
    }, 150)
  } else if (request.type === 'abort') { reply({}); send({ type: 'agent_settled', aborted: true }) }
})
