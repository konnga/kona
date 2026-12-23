#!/usr/bin/env node
// Test-only DSH plugin host. It loads Kona's actual query plugin but provides a
// synthetic read-only sessionQuery service; no vendor process or model.
import { readFileSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
if (process.argv.includes('--version')) { console.log('dsh-history-fixture'); process.exit(0) }
const args = process.argv.slice(2)
if (args[0] !== '--profile' || args[1] !== 'acp' || args[2] !== '--patch') process.exit(4)
const patch = JSON.parse(readFileSync(args[3], 'utf8')), plugin = patch.find(row => row.insert)?.insert[0]?.name
if (!patch.some(row => row.id === 'acp' && row.disabled) || !plugin) process.exit(5)
const log = (method, params) => appendFileSync(join(process.cwd(), '.dsh-history-calls.jsonl'), JSON.stringify({ method, params }) + '\n')
const config = () => JSON.parse(readFileSync(join(process.cwd(), '.dsh-history-fixture.json'), 'utf8'))
const metadata = id => config().sessions.find(row => row.header.id === id)
const read = id => { const row = metadata(id); if (row?.corrupt) throw new Error('SYNTHETIC_SECRET_FROM_VENDOR'); return { session: row?.header, events: config().events[id] ?? [] } }
log('launch', { args, plugin })
const loaded = await import(pathToFileURL(plugin).href)
loaded.apply({
  get: () => ({ await: async () => {} }),
  on: () => {},
  sessionPersistence: { stat: async id => { log('stat', { id }); return metadata(id) } },
  sessionQuery: {
    listSessions: async () => { log('listSessions'); return config().sessions },
    readTitleSnapshots: async ids => {
      log('readTitleSnapshots', { ids })
      return ids.map(sessionId => { try { const row = metadata(sessionId); return { sessionId, status: 'fulfilled', value: { session: read(sessionId).session, ...(row.title !== undefined ? { title: { title: row.title, updatedAt: 2 } } : {}) } } } catch (reason) { return { sessionId, status: 'rejected', reason } } })
    },
    readSession: async id => { log('readSession', { id }); return read(id) },
  },
})
