import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, rmSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '@kona/service/store'
import { parseCodebuddyIncremental } from '@kona/service/usage-adapters/formats/parsers/codebuddy'
import { UsageCollector, readUsageFile } from '@kona/service/usage-collector'
import { UsageParser } from '@kona/service/usage-parsers'
import { readUsageDatabase } from '@kona/service/usage-database'
import { aggregateDashboard } from '@kona/service/usage-dashboard'
import { UsagePricing, usageCost, lookupRate, validatePricing, modelsDevPricing, builtinPricing } from '@kona/service/usage-pricing'
import type { UsageRoot } from '@kona/service/usage-store'
const now = Date.now()-10000, date=new Date(now).toISOString().slice(0,10)
const base: UsageRoot={id:'test',agent:'workbuddy',profileId:'',label:'WorkBuddy',path:'/logs'}
const entry=(id='one',timestamp=now)=>({id,sessionId:'native',timestamp,cwd:'/project',providerData:{model:'deepseek-v4.1-flash',rawUsage:{prompt_tokens:100,completion_tokens:20,prompt_tokens_details:{cached_tokens:40},completion_tokens_details:{reasoning_tokens:5}}}})
function file(rows:unknown[],agent:UsageRoot['agent']='workbuddy'){const parser=new UsageParser(agent);rows.forEach(row=>parser.line(JSON.stringify(row)));return{...parser.finish(),source:{...base,agent},path:'/log',updatedAt:now}}

test('hourly/date filtering, previous period and multiple agents share the same facts',()=>{
 const first=file([entry('a',Date.parse('2026-12-07T10:00:00Z')),entry('b',Date.parse('2026-12-08T11:00:00Z')),entry('c',Date.parse('2026-12-08T12:00:00Z'))])
 const result=aggregateDashboard({days:7,date:'2026-12-08',timeZone:'UTC',agents:['workbuddy']},[first],[],[],[],Date.parse('2026-12-08T23:00:00Z'))
 assert.equal(result.totals.tokens,240);assert.equal(result.comparison.previous.tokens,120);assert.equal(result.hourly[11]!.tokens,120);assert.equal(result.hourly[12]!.tokens,120)
 assert.equal(result.daily.length,1);assert.equal(Object.values(result.projectModels)[0]![0]!.tokens,240)
 assert.equal(aggregateDashboard({...result.query,agents:['codex']},[first],[],[],[],Date.parse('2026-12-08T23:00:00Z')).totals.tokens,0)
})
test('WorkBuddy mirrored homes dedupe, independent profiles remain separate and detail supersedes DB total',()=>{
 const native=file([entry()]),mirror={...native,source:{...base,id:'international',agent:'workbuddy-ai' as const}},fallback={...native,path:'database:native',facts:[{id:'ledger',nativeId:'native',at:now,model:null,tokens:null,totalOnly:500,requests:null,fallback:true}]}
 let result=aggregateDashboard({days:7,timeZone:'UTC'},[native,mirror,fallback],[],[],[])
 assert.equal(result.totals.tokens,120);assert.equal(result.totals.requests,1);assert.equal(result.totals.unsplitTokens,0)
 result=aggregateDashboard({days:7,timeZone:'UTC'},[native,{...mirror,source:{...mirror.source,profileId:'another'}}],[],[],[])
 assert.equal(result.totals.tokens,240)
 result=aggregateDashboard({days:7,timeZone:'UTC'},[fallback],[],[],[])
 assert.equal(result.totals.tokens,500);assert.equal(result.totals.input,0);assert.equal(result.totals.unsplitTokens,500);assert.equal(result.totals.unknownRecords,0);assert.equal(result.totals.costUsd,0)
 const missing={...native,path:'database:missing',facts:[{id:'missing',nativeId:'native',at:now,model:null,tokens:null,requests:null}]}
 result=aggregateDashboard({days:7,timeZone:'UTC'},[missing],[],[],[])
 assert.equal(result.totals.unknownRecords,1)
})
test('Codex ledger adds only missing lifetime total without inventing input or requests',()=>{
 const native=file([entry()]);native.source.agent='codex';native.nativeTotal=500
 const ledger={...native,nativeTotal:undefined,path:'database:native',facts:[{id:'ledger',nativeId:'native',at:now,model:null,tokens:null,totalOnly:550,requests:null,fallback:true}]}
 const result=aggregateDashboard({days:7,timeZone:'UTC'},[native,ledger],[],[],[])
 assert.equal(result.totals.tokens,170);assert.equal(result.totals.unsplitTokens,50);assert.equal(result.totals.unknownRecords,0);assert.equal(result.totals.input,100);assert.equal(result.totals.requests,1)
})
test('WorkBuddy readonly DB metadata and ZCode request rows expose numeric facts only',async()=>{
 const home=mkdtempSync(join(tmpdir(),'kona-usage-db-'))
 try{
  const wb=join(home,'workbuddy.db'),db=new DatabaseSync(wb)
  db.exec('CREATE TABLE sessions(id TEXT,cwd TEXT);CREATE TABLE session_usage(session_id TEXT,used INTEGER,updated_at INTEGER)')
  db.prepare('INSERT INTO sessions VALUES (?,?)').run('native','/project');db.prepare('INSERT INTO session_usage VALUES (?,?,?)').run('native',1000,now);db.close()
  const result=await readUsageDatabase({...base,database:wb},new AbortController().signal)
  assert.equal(result!.cwd.get('native'),'/project');assert.equal(result!.files[0]!.file.facts[0]!.totalOnly,1000)
  const z=join(home,'zcode.sqlite'),zd=new DatabaseSync(z)
  zd.exec('CREATE TABLE model_usage(id TEXT,session_id TEXT,model_id TEXT,started_at INTEGER,completed_at INTEGER,input_tokens INTEGER,output_tokens INTEGER,reasoning_tokens INTEGER,cache_creation_input_tokens INTEGER,cache_read_input_tokens INTEGER,computed_total_tokens INTEGER)')
  zd.prepare('INSERT INTO model_usage VALUES (?,?,?,?,?,?,?,?,?,?,?)').run('u','s','glm-5.3',now,now,100,20,5,10,40,120);zd.close()
  const parsed=await readUsageDatabase({...base,agent:'zcode',database:z},new AbortController().signal)
  assert.deepEqual(parsed!.files[0]!.file.facts[0]!.tokens,{input:100,output:25,total:125,cacheRead:40,cacheWrite:10})
  const codexPath=join(home,'codex.sqlite'),cd=new DatabaseSync(codexPath)
  cd.exec('CREATE TABLE threads(id TEXT,cwd TEXT,tokens_used INTEGER,recency_at_ms INTEGER,created_at_ms INTEGER,model TEXT)')
  cd.prepare('INSERT INTO threads VALUES (?,?,?,?,?,?)').run('thread','/project',1000,now,now,'gpt-5.2-codex');cd.close()
  const codex=await readUsageDatabase({...base,agent:'codex',database:codexPath},new AbortController().signal)
  assert.equal(codex!.files[0]!.file.facts[0]!.model,'gpt-5.2-codex')
  assert.equal(codex!.files[0]!.file.facts[0]!.totalOnly,1000)
 }finally{rmSync(home,{recursive:true,force:true})}
})
test('large JSONL reads resume past 64 MB; incomplete tails, restart and rewrites remain idempotent',async()=>{
 const home=mkdtempSync(join(tmpdir(),'kona-usage-large-'));const root={...base,path:join(home,'logs')};mkdirSync(root.path)
 const path=join(root.path,'native.jsonl');const filler=JSON.stringify({type:'unused',body:'x'.repeat(512*1024)})+'\n'
 writeFileSync(path,JSON.stringify(entry())+'\n');for(let i=0;i<140;i++)appendFileSync(path,filler);appendFileSync(path,JSON.stringify(entry('two'))+'\n{"id":')
 let store=new Store(home),collector=new UsageCollector(store.usage)
 try{
  await collector.refresh([root],true);assert.equal(store.usage.files([root])[0]!.cursor!.complete,false)
  await collector.close();store.close();store=new Store(home);collector=new UsageCollector(store.usage)
  for(let i=0;i<4;i++)await collector.refresh([root],true)
  assert.equal(store.usage.files([root])[0]!.facts.length,2)
  assert.equal(store.usage.files([root])[0]!.cursor!.complete,false)
  appendFileSync(path,'"ignored"}\n');await collector.refresh([root],true)
  assert.equal(store.usage.files([root])[0]!.cursor!.complete,true)
  assert.equal(store.usage.files([root])[0]!.facts.length,2)
  writeFileSync(path,JSON.stringify(entry('replacement'))+'\n');await collector.refresh([root],true)
  assert.equal(store.usage.files([root])[0]!.facts.length,1)
 }finally{await collector.close();store.close();rmSync(home,{recursive:true,force:true})}
})
test('oversized non-usage lines do not trap the incremental reader at the same chunk',async()=>{
 const home=mkdtempSync(join(tmpdir(),'kona-usage-huge-line-')),root={...base,path:home},path=join(home,'native.jsonl')
 try{
  writeFileSync(path,JSON.stringify(entry())+'\n{"body":"');for(let i=0;i<40;i++)appendFileSync(path,'x'.repeat(1024*1024));appendFileSync(path,'"}\n'+JSON.stringify(entry('after'))+'\n')
  const first=await readUsageFile(path,root,new AbortController().signal);assert(!first.file.cursor!.complete)
  const last=await readUsageFile(path,root,new AbortController().signal,first.file);assert(last.file.cursor!.complete);assert.equal(last.file.facts.length,2);assert(last.file.issues.length)
 }finally{rmSync(home,{recursive:true,force:true})}
})
test('partial trailing JSON never advances a persisted cursor',async()=>{
 const home=mkdtempSync(join(tmpdir(),'kona-usage-tail-'));const root={...base,path:home},path=join(home,'native.jsonl')
 try{const first=JSON.stringify(entry())+'\n';writeFileSync(path,first+'{"id":');const a=await readUsageFile(path,root,new AbortController().signal);assert.equal(a.file.cursor!.offset,Buffer.byteLength(first));appendFileSync(path,'"skip"}\n'+JSON.stringify(entry('two'))+'\n');const b=await readUsageFile(path,root,new AbortController().signal,a.file);assert.equal(b.file.facts.length,2);assert(b.file.cursor!.complete)}finally{rmSync(home,{recursive:true,force:true})}
})
test('curated Models.dev pricing refresh, scoped rates, offline cache and legacy cache rejection',async()=>{
 assert.equal(Object.keys(builtinPricing.exact).length,507)
 assert(lookupRate('workbuddy/glm-5.3-flash'));assert(lookupRate('claude-sonnet-4.5','claude'));assert.equal(lookupRate('__proto__'),null)
 assert.throws(()=>validatePricing({exact:{model:{input:-1}}}))
 const home=mkdtempSync(join(tmpdir(),'kona-pricing-')),legacyHome=mkdtempSync(join(tmpdir(),'kona-pricing-legacy-'))
 const catalog={openai:{models:{...Object.fromEntries(Array.from({length:100},(_,i)=>[`catalog-${i}`,{cost:{input:1,output:2}}])),'custom-model':{cost:{input:2,output:4,cache_read:.2,cache_write:2}},'ambiguous-model':{cost:{input:3,output:5}}}},anthropic:{models:{'ambiguous-model':{cost:{input:4,output:6}}}},gateway:{models:{'gateway-model':{cost:{input:.01,output:.02}}}}}
 try{
  const overlay=modelsDevPricing(catalog)
  assert.equal(lookupRate('custom-model','',overlay)!.input,2)
  assert.equal(lookupRate('ambiguous-model','',overlay),null,'ambiguous model IDs are not priced from an arbitrary provider')
  assert.equal(lookupRate('gateway-model','',overlay),null,'unlisted gateway providers are excluded')
  const live=new UsagePricing(home,async input=>{assert.equal(input,'https://models.dev/api.json');return new Response(JSON.stringify(catalog),{status:200})});await live.refresh();assert.equal(lookupRate('custom-model','',live.data)!.output,4);assert.match(live.version,/^models\.dev · 更新 /);await live.close()
  const cached=JSON.parse(readFileSync(join(home,'usage-pricing.json'),'utf8'));assert.equal(cached.source,'models.dev')
  const offline=new UsagePricing(home,async()=>{throw new Error('offline')});await offline.refresh();assert.equal(lookupRate('custom-model','',offline.data)!.output,4);await offline.close()
  const invalid=new UsagePricing(home,async()=>new Response(JSON.stringify({openai:{models:{broken:{cost:{input:-1,output:2}}}}})));await invalid.refresh();assert.equal(lookupRate('custom-model','',invalid.data)!.input,2);await invalid.close()
  writeFileSync(join(legacyHome,'usage-pricing.json'),JSON.stringify({at:Date.now(),data:{exact:{'legacy/model':{input:1,output:1}}}}))
  const legacy=new UsagePricing(legacyHome,async()=>{throw new Error('offline')});await legacy.refresh();assert.equal(legacy.data,null);assert.equal(lookupRate('legacy/model','',legacy.data),null);await legacy.close()
 }finally{rmSync(home,{recursive:true,force:true});rmSync(legacyHome,{recursive:true,force:true})}
})
test('WorkBuddy HY4 Flash compact IDs use the model rate and track explicit remote prices', () => {
 const canonical = lookupRate('tencent/hy4-flash')
 for (const model of ['hy4flash-free', 'workbuddy/hy4flash-free', ' WORKBUDDY/HY4FLASH-FREE ']) {
  assert.deepEqual(lookupRate(model, 'dsh'), canonical)
  const native = file([entry()]); native.source.agent = 'dsh'; native.facts[0]!.model = model
  const result = aggregateDashboard({ days: 7, timeZone: 'UTC' }, [native], [], [], [])
  assert.equal(result.totals.tokens, 120)
  assert.equal(result.totals.unpricedTokens, 0)
  assert.equal(result.totals.pricedTokens, 120)
  assert.equal(result.totals.costUsd, (60 * canonical!.input! + 20 * canonical!.output! + 40 * canonical!.cache_read!) / 1e6)
 }
 const rates = { input: 2, output: 4, cache_read: .2 }
 const overlay = { exact: { 'tencent/hy4-flash': rates }, fuzzy: [{ match: 'hy4', ref: 'tencent/hy4' }] }
 assert.deepEqual(lookupRate('workbuddy/hy4flash-free', 'dsh', overlay), rates)
 const direct = { input: 1, output: 3, cache_read: .1 }
 assert.deepEqual(lookupRate('workbuddy/hy4flash-free', 'dsh', { exact: { ...overlay.exact, 'workbuddy/hy4flash-free': direct } }), direct)
 assert.equal(lookupRate('workbuddy/hy4free', 'dsh'), null)
 assert.equal(lookupRate('other/hy4flash-free', 'dsh'), null)
 const v41 = lookupRate('tencent/hy4.1-flash')
 assert.deepEqual(v41, { input: 0.07, output: 0.281, cache_read: 0.003 })
 for (const model of ['hy4.1-flash-free', 'workbuddy/hy4.1-flash-free', ' WORKBUDDY/HY4.1-FLASH-FREE ', 'tencent/hy4.1-flash-free']) {
  assert.deepEqual(lookupRate(model, 'dsh'), v41)
  const native = file([entry()]); native.source.agent = 'dsh'; native.facts[0]!.model = model
  const result = aggregateDashboard({ days: 7, timeZone: 'UTC' }, [native], [], [], [])
  assert.equal(result.totals.unpricedTokens, 0)
  assert.equal(result.totals.pricedTokens, 120)
  assert.equal(result.totals.costUsd, (60 * v41!.input! + 20 * v41!.output! + 40 * v41!.cache_read!) / 1e6)
 }
 const v41Rates = { input: 0.1, output: 0.4, cache_read: 0.01 }
 const v41Overlay = { exact: { 'tencent/hy4.1-flash': v41Rates }, fuzzy: [{ match: 'hy4', ref: 'tencent/hy4' }] }
 assert.deepEqual(lookupRate('workbuddy/hy4.1-flash-free', 'dsh', v41Overlay), v41Rates)
})
test('Antigravity Orchestrator and Gemini 4 aliases resolve to canonical rates and track remote overrides', () => {
 const neon = lookupRate('google/gemini-4-neon')
 const carbon = lookupRate('google/gemini-4-carbon')
 const hydrogen = lookupRate('google/gemini-4-hydrogen')
 for (const model of ['orchestrator-neon', 'gemini-pro-orchestrator-neon', 'gemini-neon']) {
  assert.deepEqual(lookupRate(model, 'antigravity'), neon)
 }
 for (const model of ['orchestrator-carbon', 'gemini-pro-orchestrator', 'gemini-carbon']) {
  assert.deepEqual(lookupRate(model, 'antigravity'), carbon)
 }
 assert.deepEqual(lookupRate('gemini-hydrogen', 'antigravity'), hydrogen)
 assert.deepEqual(lookupRate('orchestrator', 'antigravity'), neon)
 assert.equal(lookupRate('orchestrator', 'codex'), null)
 const neonRates = { input: 5, output: 20, cache_read: 0.25 }
 assert.deepEqual(lookupRate('orchestrator-neon', 'antigravity', { exact: { 'google/gemini-4-neon': neonRates } }), neonRates)
})
test('CodeBuddy cache fields preserve evidence instead of turning missing values into zero',async()=>{
 const home=mkdtempSync(join(tmpdir(),'kona-codebuddy-cache-evidence-')),path=join(home,'session.jsonl')
 try{
  const base={type:'message',role:'assistant',sessionId:'session',timestamp:now,providerData:{model:'gpt-5.2-codex'}}
  const complete={...base,uuid:'complete',providerData:{...base.providerData,rawUsage:{prompt_tokens:100,completion_tokens:20,prompt_tokens_details:{cached_tokens:40},cache_creation_input_tokens:0}}}
  const missing={...base,uuid:'missing',timestamp:now+1,providerData:{model:'gpt-5.1',rawUsage:{prompt_tokens:100,completion_tokens:20}}}
  writeFileSync(path,[complete,missing].map(row=>JSON.stringify(row)).join('\n')+'\n')
  const parsed=await parseCodebuddyIncremental({},new Date(now-86400000).toISOString(),{env:{...process.env,CODEBUDDY_HOME:home,CODEBUDDY_EXTENSION_ROOTS:join(home,'missing-extension')},projectFiles:[path],defaultModel:'gpt-5.2-codex'})
  const rows=parsed.result.buckets
  assert.equal(rows.length,2)
  assert.deepEqual([rows[0]!.local_metrics!.cacheReadComplete,rows[0]!.local_metrics!.cacheWriteComplete],[true,true])
  assert.deepEqual([rows[1]!.local_metrics!.cacheReadComplete,rows[1]!.local_metrics!.cacheWriteComplete],[true,true])
  assert.equal(rows[0]!.local_metrics!.requestCountComplete,false,'one assistant loop can contain more than one model call')
  const codebuddyCost=rows.reduce((sum,row)=>sum+usageCost({id:'fact',nativeId:'session',at:now,model:row.model,tokens:{input:row.input_tokens+row.cached_input_tokens+row.cache_creation_input_tokens,output:row.output_tokens+row.reasoning_output_tokens,total:row.total_tokens,cacheRead:row.cached_input_tokens,cacheWrite:row.cache_creation_input_tokens},requests:null},'codebuddy')!,0)
  assert(codebuddyCost>0)
 }finally{rmSync(home,{recursive:true,force:true})}
})
test('Antigravity transcript estimates are explicit and raw text never persists',()=>{
 const parser=new UsageParser('antigravity',{nativeId:'a',cwd:'',model:'gemini-3-pro'})
 parser.line(JSON.stringify({type:'USER_INPUT',created_at:new Date(now-1).toISOString(),content:'12345678'}))
 parser.line(JSON.stringify({type:'PLANNER_RESPONSE',created_at:new Date(now).toISOString(),content:'你好',thinking:'abcd'}))
 const result=parser.finish();assert.equal(result.facts[0]!.tokens!.total,5);assert(result.facts[0]!.estimated);assert(!JSON.stringify(result).includes('你好'))
})
test('Antigravity model selection keeps Orchestrator variants distinct while stripping effort tags',()=>{
 const parser=new UsageParser('antigravity',{nativeId:'b',cwd:'',model:'gemini-4-hydrogen'})
 parser.line(JSON.stringify({type:'USER_SETTINGS_CHANGE',created_at:new Date(now-4).toISOString(),content:'The user changed setting `Model Selection` from None to Gemini Helium (High).'}))
 parser.line(JSON.stringify({type:'PLANNER_RESPONSE',created_at:new Date(now-3).toISOString(),content:'abcd'}))
 parser.line(JSON.stringify({type:'USER_SETTINGS_CHANGE',created_at:new Date(now-2).toISOString(),content:'The user changed setting `Model Selection` from Gemini Helium (High) to Orchestrator (Neon).'}))
 parser.line(JSON.stringify({type:'PLANNER_RESPONSE',created_at:new Date(now-1).toISOString(),content:'efgh'}))
 parser.line(JSON.stringify({type:'USER_SETTINGS_CHANGE',created_at:new Date(now).toISOString(),content:'The user changed setting `Model Selection` from Orchestrator (Neon) to Orchestrator (Carbon).'}))
 parser.line(JSON.stringify({type:'PLANNER_RESPONSE',created_at:new Date(now+1).toISOString(),content:'ijkl'}))
 assert.deepEqual(parser.finish().facts.map(f=>f.model),['gemini-helium','orchestrator-neon','orchestrator-carbon'])
})
test('Antigravity native PLANNER_RESPONSE records exact tokens, canonical model IDs, and skips placeholder models', () => {
 const parser = new UsageParser('antigravity', { nativeId: 'native-agy', cwd: '' })
 parser.line(JSON.stringify({ type: 'USER_SETTINGS_CHANGE', created_at: new Date(now - 5).toISOString(), content: 'The user changed setting `Model Selection` from None to Gemini Neon (High).' }))
 parser.line(JSON.stringify({ type: 'PLANNER_RESPONSE', step_index: 1, created_at: new Date(now - 4).toISOString(), model: 'gemini-4-neon-high', input_tokens: 2000, cache_read_tokens: 15000, output_tokens: 300 }))
 parser.line(JSON.stringify({ type: 'PLANNER_RESPONSE', step_index: 2, created_at: new Date(now - 3).toISOString(), model: 'gemini-helium-high', input_tokens: 1000, cache_read_tokens: 4000, output_tokens: 100 }))
 parser.line(JSON.stringify({ type: 'PLANNER_RESPONSE', step_index: 3, created_at: new Date(now - 2).toISOString(), model: 'gemini-4-carbon-high', input_tokens: 500, cache_read_tokens: 2000, output_tokens: 50 }))
 parser.line(JSON.stringify({ type: 'PLANNER_RESPONSE', step_index: 4, created_at: new Date(now - 1).toISOString(), model: 'gemini-4-hydrogen-tiered-high', input_tokens: 400, cache_read_tokens: 0, output_tokens: 100 }))
 parser.line(JSON.stringify({ type: 'PLANNER_RESPONSE', step_index: 5, created_at: new Date(now).toISOString(), model: 'MODEL_PLACEHOLDER_M556', input_tokens: 100, cache_read_tokens: 200, output_tokens: 20 }))
 const facts = parser.finish().facts
 assert.deepEqual(facts.map(f => f.model), ['gemini-4-neon', 'gemini-helium', 'gemini-4-carbon', 'gemini-4-hydrogen', 'gemini-4-hydrogen'])
 assert.deepEqual(facts.map(f => f.tokens!.total), [17300, 5100, 2550, 500, 320])
 assert.deepEqual(facts.map(f => f.tokens!.input), [17000, 5000, 2500, 400, 300])
 assert.deepEqual(facts.map(f => f.tokens!.cacheRead), [15000, 4000, 2000, 0, 200])
 assert.equal(facts.some(f => f.estimated), false)
 const fallback = new UsageParser('antigravity', { nativeId: 'old-agy', cwd: '' })
 fallback.line(JSON.stringify({ type: 'USER_SETTINGS_CHANGE', created_at: new Date(now - 1).toISOString(), content: 'The user changed setting `Model Selection` from None to Gemini Neon (High).' }))
 fallback.line(JSON.stringify({ type: 'PLANNER_RESPONSE', created_at: new Date(now).toISOString(), content: 'abcd' }))
 const fallbackFact = fallback.finish().facts[0]!
 assert.equal(fallbackFact.model, 'gemini-4-neon')
 assert.equal(fallbackFact.estimated, true)
})
test('aggregateDashboard supports all-time (days: 0) and custom startDate/endDate ranges', () => {
 const d1 = Date.parse('2026-10-01T12:00:00Z')
 const d2 = Date.parse('2026-12-10T12:00:00Z')
 const d3 = Date.parse('2026-12-20T12:00:00Z')
 const file = {
  path: '/logs/a.jsonl',
  source: { ...base, agent: 'codex' },
  nativeId: 's1',
  cwd: '/project',
  parentId: null,
  issues: [],
  updatedAt: d3,
  facts: [
   { id: 'f1', nativeId: 's1', at: d1, model: 'gpt-5', tokens: { input: 10, output: 5, total: 15, cacheRead: 0, cacheWrite: 0 }, requests: 1 },
   { id: 'f2', nativeId: 's1', at: d2, model: 'gpt-5', tokens: { input: 20, output: 10, total: 30, cacheRead: 0, cacheWrite: 0 }, requests: 1 },
   { id: 'f3', nativeId: 's1', at: d3, model: 'gpt-5', tokens: { input: 40, output: 20, total: 60, cacheRead: 0, cacheWrite: 0 }, requests: 1 },
  ],
 }
 const all = aggregateDashboard({ days: 0, timeZone: 'UTC' }, [file], [], [], [], d3)
 assert.equal(all.from, '2026-10-01')
 assert.equal(all.to, '2026-12-20')
 assert.equal(all.totals.tokens, 105)
 assert.equal(all.comparison.previous.tokens, 0)
 const custom = aggregateDashboard({ days: 7, timeZone: 'UTC', startDate: '2026-12-09', endDate: '2026-12-11' }, [file], [], [], [], d3)
 assert.equal(custom.from, '2026-12-09')
 assert.equal(custom.to, '2026-12-11')
 assert.equal(custom.totals.tokens, 30)
})
test('Antigravity collection selects canonical transcripts and removes indexed full/chunk mirrors', async () => {
 const home = mkdtempSync(join(tmpdir(), 'kona-antigravity-mirrors-'))
 const root = { ...base, agent: 'antigravity', path: join(home, 'brain') }
 const store = new Store(join(home, 'store')), collector = new UsageCollector(store.usage)
 const rows = [
  { type: 'USER_INPUT', created_at: new Date(now - 1).toISOString(), content: '12345678' },
  { type: 'PLANNER_RESPONSE', created_at: new Date(now).toISOString(), content: '你好', thinking: 'abcd' },
 ]
 const body = rows.map(row => JSON.stringify(row)).join('\n') + '\n'
 const canonical: string[] = []
 try {
  for (const id of ['session-a', 'session-b']) {
   const logs = join(root.path, id, '.system_generated', 'logs')
   mkdirSync(join(logs, 'chunks', 'transcript'), { recursive: true })
   const path = join(logs, 'transcript.jsonl'), mirror = join(logs, 'transcript_full.jsonl')
   canonical.push(path)
   writeFileSync(path, body); writeFileSync(mirror, body); writeFileSync(join(logs, 'chunks', 'transcript', '00000001.jsonl'), body)
   // Simulate a persisted mirror left by the old broad JSONL discovery.
   const old = await readUsageFile(mirror, root, new AbortController().signal)
   store.usage.save(root, mirror, old.stamp, old.file)
  }
  await collector.refresh([root], true)
  assert.deepEqual(store.usage.files([root]).map(file => file.path).sort(), canonical.sort())
  assert.equal(aggregateDashboard({ days: 7, timeZone: 'UTC' }, store.usage.files([root]), [], [], []).totals.tokens, 10)
  await collector.refresh([root], true)
  assert.equal(store.usage.files([root]).length, 2)
  assert(!JSON.stringify(store.usage.files([root])).includes('你好'))
 } finally { await collector.close(); store.close(); rmSync(home, { recursive: true, force: true }) }
})
