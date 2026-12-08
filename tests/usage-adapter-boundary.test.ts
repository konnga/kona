import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../src/service/store.ts'
import { ExternalUsageCollector, EXTERNAL_USAGE_SOURCES } from '../src/service/usage-external.ts'
import { usageAdapters } from '../src/service/usage-adapters/index.ts'
import { USAGE_SOURCES, USAGE_SOURCE_LABELS } from '../src/shared/usage-sources.ts'
import { aggregateDashboard } from '../src/service/usage-dashboard.ts'
import { parseCommandCodeIncremental } from '../src/service/usage-adapters/formats/parsers/command-code.ts'

test('every reference source maps to a native reader or an isolated adapter',()=>{
 const native=['claude','codex','pi','dsh','workbuddy','zcode','antigravity']
 assert.equal(USAGE_SOURCES.length,42)
 assert.deepEqual([...new Set([...native,...Object.keys(usageAdapters)])].sort(),[...USAGE_SOURCES].sort())
 assert.deepEqual([...EXTERNAL_USAGE_SOURCES].sort(),Object.keys(usageAdapters).sort())
 for(const source of USAGE_SOURCES)assert(USAGE_SOURCE_LABELS[source])
})
test('Command Code camelCase usage, duplicate fragments and cache writes match its format contract',async()=>{
 const home=mkdtempSync(join(tmpdir(),'kona-command-code-')),previous=process.env.COMMAND_CODE_HOME
 process.env.COMMAND_CODE_HOME=home
 try{
  mkdirSync(join(home,'projects','test'),{recursive:true})
  const row={type:'message',cwd:'/project',timestamp:new Date().toISOString(),message:{role:'assistant',id:'message-1',model:'gpt-6.2-sol'},usage:{inputTokens:100,outputTokens:20,cacheReadTokens:40,cacheWriteTokens:10}}
  writeFileSync(join(home,'projects','test','session.jsonl'),[JSON.stringify(row),JSON.stringify(row)].join('\n')+'\n')
  const first=await parseCommandCodeIncremental({},'2020-01-01T00:00:00.000Z')
  assert.equal(first.result.buckets.length,1);assert.equal(first.result.buckets[0]!.total_tokens,130)
  assert.equal(first.result.buckets[0]!.input_tokens,60);assert.equal(first.result.buckets[0]!.conversation_count,1)
  const again=await parseCommandCodeIncremental(first.cursors,'2020-01-01T00:00:00.000Z');assert.equal(again.result.buckets.length,0)
 }finally{if(previous===undefined)delete process.env.COMMAND_CODE_HOME;else process.env.COMMAND_CODE_HOME=previous;rmSync(home,{recursive:true,force:true})}
})
test('isolated Gemini adapter returns only numeric projection, refreshes without duplication and retains inaccessible-source history',async()=>{
 const home=mkdtempSync(join(tmpdir(),'kona-adapter-contract-')),gemini=join(home,'gemini'),previous=process.env.GEMINI_HOME
 process.env.GEMINI_HOME=gemini
 const chats=join(gemini,'tmp','project','chats');mkdirSync(chats,{recursive:true})
 const path=join(chats,'session-1.json'),now=new Date().toISOString()
 writeFileSync(path,JSON.stringify({sessionId:'native',projectHash:'project',startTime:now,lastUpdated:now,messages:[{id:'m',type:'gemini',timestamp:now,model:'gemini-3-pro',content:'private-transcript-body',tokens:{input:100,output:20,cached:40,thoughts:5,tool:0,total:165}}]}))
 const store=new Store(join(home,'kona')),collector=new ExternalUsageCollector(store.usage,store.home,['gemini'])
 try{
  await collector.refresh(true)
  const data=aggregateDashboard({days:7,timeZone:'UTC'},collector.files(),[],[],[])
  assert.equal(data.totals.tokens,165)
  assert.equal(collector.files().length,1)
  assert(!JSON.stringify(collector.files()).includes('private-transcript-body'))
  await collector.refresh(true);assert.equal(aggregateDashboard({days:7,timeZone:'UTC'},collector.files(),[],[],[]).totals.tokens,165)
  rmSync(gemini,{recursive:true,force:true});await collector.refresh(true)
  assert.equal(aggregateDashboard({days:7,timeZone:'UTC'},collector.files(),[],[],[]).totals.tokens,165)
  assert(!readFileSync(join(store.home,'kona.sqlite')).includes(Buffer.from('private-transcript-body')))
 }finally{await collector.close();store.close();if(previous===undefined)delete process.env.GEMINI_HOME;else process.env.GEMINI_HOME=previous;rmSync(home,{recursive:true,force:true})}
})
