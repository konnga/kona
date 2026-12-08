import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../src/service/store.ts'
import { UsageCollector, readUsageFile } from '../src/service/usage-collector.ts'
import { UsageParser } from '../src/service/usage-parsers.ts'
import { readUsageDatabase } from '../src/service/usage-database.ts'
import { aggregateDashboard } from '../src/service/usage-dashboard.ts'
import { UsagePricing, usageCost, lookupRate, validatePricing, builtinPricing } from '../src/service/usage-pricing.ts'
import type { UsageRoot } from '../src/service/usage-store.ts'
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
 assert.equal(result.totals.tokens,500);assert.equal(result.totals.input,0);assert.equal(result.totals.unsplitTokens,500);assert.equal(result.totals.costUsd,0)
})
test('Codex ledger adds only missing lifetime total without inventing input or requests',()=>{
 const native=file([entry()]);native.source.agent='codex';native.nativeTotal=500
 const ledger={...native,nativeTotal:undefined,path:'database:native',facts:[{id:'ledger',nativeId:'native',at:now,model:null,tokens:null,totalOnly:550,requests:null,fallback:true}]}
 const result=aggregateDashboard({days:7,timeZone:'UTC'},[native,ledger],[],[],[])
 assert.equal(result.totals.tokens,170);assert.equal(result.totals.unsplitTokens,50);assert.equal(result.totals.input,100);assert.equal(result.totals.requests,1)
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
test('full pricing table, validated overlay, offline cache and invalid-response fallback',async()=>{
 assert.equal(Object.keys(builtinPricing.exact).length,506)
 assert(lookupRate('workbuddy/glm-5.3-flash'));assert(lookupRate('claude-sonnet-4.5','claude'));assert.equal(lookupRate('__proto__'),null)
 assert.throws(()=>validatePricing({exact:{model:{input:-1}}}))
 const home=mkdtempSync(join(tmpdir(),'kona-pricing-'));const overlay={exact:{'custom/model':{input:2,output:4,cache_read:.2,cache_write:2}}}
 try{
  const live=new UsagePricing(home,async()=>new Response(JSON.stringify(overlay),{status:200}));await live.refresh();assert.equal(lookupRate('custom/model','',live.data)!.input,2);await live.close()
  const offline=new UsagePricing(home,async()=>{throw new Error('offline')});await offline.refresh();assert.equal(lookupRate('custom/model','',offline.data)!.output,4);await offline.close()
  const invalid=new UsagePricing(home,async()=>new Response('{"exact":{"model":{"input":-1}}}'));await invalid.refresh();assert.equal(lookupRate('custom/model','',invalid.data)!.input,2);await invalid.close()
 }finally{rmSync(home,{recursive:true,force:true})}
})
test('Antigravity transcript estimates are explicit and raw text never persists',()=>{
 const parser=new UsageParser('antigravity',{nativeId:'a',cwd:'',model:'gemini-3-pro'})
 parser.line(JSON.stringify({type:'USER_INPUT',created_at:new Date(now-1).toISOString(),content:'12345678'}))
 parser.line(JSON.stringify({type:'PLANNER_RESPONSE',created_at:new Date(now).toISOString(),content:'你好',thinking:'abcd'}))
 const result=parser.finish();assert.equal(result.facts[0]!.tokens!.total,5);assert(result.facts[0]!.estimated);assert(!JSON.stringify(result).includes('你好'))
})
