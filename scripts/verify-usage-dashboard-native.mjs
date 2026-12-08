// Real installed native runtimes with a local model endpoint. No cloud account or key is used.
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { zstdDecompressSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { UsageDashboardService } from '../src/service/usage-dashboard.ts'
import { usageRoots } from '../src/service/usage-collector.ts'
import { Store } from '../src/service/store.ts'
import { Manager } from '../src/service/manager.ts'
import { findExecutable } from '../src/service/agents/catalog.ts'
const home=realpathSync(mkdtempSync(join(tmpdir(),'kona-usage-dashboard-native-'))),project=join(home,'project');mkdirSync(project)
let installed=[];try{installed=JSON.parse(readFileSync('.verification/agent-install-live.json','utf8')).results}catch{}
const report={date:new Date().toISOString(),evidence:'real installed Codex/Claude/Pi/DSH through Manager and isolated account profiles; local deterministic model HTTP, no cloud model',passed:false,results:[],requests:[]}
let failure
const server=createServer(async(req,res)=>{
 try{
  const chunks=[];for await(const chunk of req)chunks.push(chunk)
  let bytes=Buffer.concat(chunks);if(req.headers['content-encoding']==='zstd')bytes=zstdDecompressSync(bytes)
  if(req.url.includes('count_tokens')){res.end(JSON.stringify({input_tokens:10}));return}
  if(!req.url.includes('responses')&&!req.url.includes('messages')&&!req.url.includes('chat/completions')){res.writeHead(404);res.end('{}');return}
  const body=JSON.parse(bytes.toString()),key=String(req.headers.authorization??req.headers['x-api-key']??'').replace(/^Bearer /,'')
  assert(['PROFILE_ONE','PROFILE_TWO'].includes(key), 'runtime must use the selected profile key')
  report.requests.push({api:req.url,profile:key==='PROFILE_ONE'?'one':'two',model:body.model})
  const text=key==='PROFILE_ONE'?'PROFILE_ONE_REPLY':'PROFILE_TWO_REPLY'
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  const event=v=>res.write(`event: ${v.type}\ndata: ${JSON.stringify(v)}\n\n`)
  if(req.url.includes('responses')){
   const item={type:'message',id:'msg_'+randomUUID(),role:'assistant',status:'completed',content:[{type:'output_text',text,annotations:[]}]}
   event({type:'response.created',response:{id:'resp',object:'response',status:'in_progress',output:[]}})
   event({type:'response.output_item.added',output_index:0,item:{...item,content:[]}})
   event({type:'response.output_text.delta',item_id:item.id,output_index:0,content_index:0,delta:text})
   event({type:'response.output_item.done',output_index:0,item})
   event({type:'response.completed',response:{id:'resp',object:'response',status:'completed',output:[item],usage:{input_tokens:10,output_tokens:5,total_tokens:15}}})
  }else if(req.url.includes('messages')){
   const message={id:'msg_'+randomUUID(),type:'message',role:'assistant',model:body.model,content:[],stop_reason:null,stop_sequence:null,usage:{input_tokens:10,output_tokens:1}}
   event({type:'message_start',message});event({type:'content_block_start',index:0,content_block:{type:'text',text:''}});event({type:'content_block_delta',index:0,delta:{type:'text_delta',text}});event({type:'content_block_stop',index:0});event({type:'message_delta',delta:{stop_reason:'end_turn',stop_sequence:null},usage:{output_tokens:5}});event({type:'message_stop'})
  }else{
   res.write('data: '+JSON.stringify({id:'chat',object:'chat.completion.chunk',created:1,model:body.model,choices:[{index:0,delta:{role:'assistant',content:text},finish_reason:null}]})+'\n\n')
   res.write('data: '+JSON.stringify({id:'chat',object:'chat.completion.chunk',created:1,model:body.model,choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15}})+'\n\ndata: [DONE]\n\n')
  }
  res.end()
 }catch(error){failure=error;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
let store=new Store(join(home,'data')),manager=new Manager(store,()=>{})
let usage=new UsageDashboardService(store,manager.profiles,()=>usageRoots(store.home,manager.profiles.all()).filter(root=>root.profileId))
async function run(session,text){manager.send(session.id,text);const deadline=Date.now()+45000;while(Date.now()<deadline){if(failure)throw failure;if(['idle','error'].includes(store.session(session.id).state))break;await new Promise(r=>setTimeout(r,50))};const detail=manager.detail(session.id);assert.equal(detail.session.state,'idle',detail.items.filter(i=>i.kind==='notice').map(i=>i.text).join(';'));assert(detail.items.some(i=>i.kind==='assistant'&&i.text.includes('PROFILE_ONE_REPLY')))}
try{
 const projectInfo=await manager.addProject(project)
 for(const id of ['codex','claude','pi','dsh']){
  const candidate=process.env[`KONA_${id.toUpperCase()}_BINARY`]??installed.find(x=>x.id===id)?.command; const command=candidate&&await findExecutable(candidate)||await findExecutable(id==='dsh'?'/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh':id)
  if(!command){report.results.push({id,state:'missing'});continue}
  await manager.configureAgent(id,command)
  const endpoint=`http://127.0.0.1:${server.address().port}${id==='codex'||id==='pi'?'/v1':''}`
  const one=await manager.addAgentProfile({id:randomUUID(),agentId:id,name:'one',kind:'api',endpoint,model:id==='claude'?'claude-sonnet-4-5':id==='dsh'?'["deepseek-official","deepseek-v4-flash"]':'fixture-model',createdAt:Date.now()});manager.profiles.secret(one.id,'PROFILE_ONE');await manager.selectAgentProfile(id,one.id)
  const session=await manager.createSession({projectId:projectInfo.id,agentId:id,historyMode:'native'})
  await run(session,'Reply with the prepared marker. Do not use tools.')
  const nativeId=store.session(session.id).nativeId;assert(nativeId)
  const firstEnd = manager.detail(session.id).items.find(item => item.presentation === 'turn-end')
  assert.equal(firstEnd?.turn?.tokens?.total, 15, `${id}: first turn usage`)
  assert(firstEnd.turn.endedAt > 0); assert(firstEnd.turn.durationMs >= 0)
  const first = await manager.sessionMetrics(session.id)
  assert(first.usage.tokens && first.usage.tokens.total >= 15, `${id}: missing native tokens ${JSON.stringify(first)}`)
  assert(first.usage.context && first.usage.context.used > 0, `${id}: missing native context ${JSON.stringify(first)}`)
  await run(session,'Continue with the same marker. Do not use tools.')
  const secondEnd = manager.detail(session.id).items.find(item => item.presentation === 'turn-end')
  assert.equal(secondEnd?.turn?.tokens?.total, 15, `${id}: second turn must not show cumulative 30`)
  const oldReport = store.runResults.report(firstEnd.runId)
  assert.equal(oldReport.turnSummary.tokens.total, 15); assert.equal(oldReport.turnSummary.endedAt, firstEnd.turn.endedAt)
  const history = await manager.nativeHistory({ projectId: projectInfo.id, agentId: id, nativeId })
  if (id === 'dsh' || id === 'codex') assert.equal(history.items.filter(item => item.presentation === 'turn-end' && item.turn?.tokens?.total === 15).length, 2, `${id}: both native turn footers`)
  const second = await manager.sessionMetrics(session.id)
  assert(second.usage.tokens.total >= first.usage.tokens.total, `${id}: cumulative tokens regressed`)
  assert.equal(second.timing.runs, 2); assert(second.timing.executionMs > 0); assert.equal(second.timing.activeStartedAt, null)
  const stored = JSON.parse(store.setting(`session.${session.id}.usage`)); assert.equal(stored.tokens.total, second.usage.tokens.total)
  report.results.push({id,state:'passed',first:first.usage,second:second.usage,timing:second.timing.runs,durationMs:second.timing.executionMs})

 }
 const query={days:7,timeZone:'Asia/Shanghai'}
 const first=await usage.read(query,true),again=await usage.read(query,true)
 for(const id of ['codex','claude','pi','dsh']) {
  const row=first.agents.find(a=>a.id===id);assert(row, id+': dashboard missing source')
  assert.equal(row.tokens,30,id+': dashboard double counted or lost native consumption')
  const files=store.usage.files(usageRoots(store.home,manager.profiles.all()).filter(root=>root.profileId&&root.agent===id))
  assert(files.some(f=>f.facts.length>=2),id+': must collect real native records, not just runtime fallback')
 }
 assert.deepEqual(first.totals,again.totals);assert.equal(first.totals.tokens,120)
 assert(first.sessions.every(s=>s.sessionId), 'all real records must associate with Kona sessions')
 assert(!JSON.stringify(store.usage.files(usageRoots(store.home,manager.profiles.all()))).includes('PROFILE_ONE_REPLY'))
 report.dashboard={totals:first.totals,agents:first.agents,sources:first.sources,notices:first.notices,idempotent:true,bodyFree:true}
 await usage.close()
 const saved = store.sessions().map(session => ({ id: session.id, usage: store.setting(`session.${session.id}.usage`), timing: store.sessionTiming(session.id), summaries: store.sessionRuns(session.id).map(run => store.runResults.report(run.id)?.turnSummary) }))
 await manager.close(); store=new Store(join(home,'data')); manager=new Manager(store,()=>{})
 usage=new UsageDashboardService(store,manager.profiles,()=>usageRoots(store.home,manager.profiles.all()).filter(root=>root.profileId))
 assert.deepEqual((await usage.read(query,true)).totals,first.totals)
 for(const value of saved){ assert.equal(store.setting(`session.${value.id}.usage`),value.usage); assert.deepEqual(store.sessionTiming(value.id),value.timing); assert.deepEqual(store.sessionRuns(value.id).map(run => store.runResults.report(run.id)?.turnSummary), value.summaries); assert.equal(store.items(value.id).filter(item=>['user','assistant','thinking','tool'].includes(item.kind)).length,0) }
 report.restartMetadataOnly=true
 report.passed=report.results.every(r=>r.state==='passed')
}finally{await usage.close();await manager.close();server.closeAllConnections();await new Promise(r=>server.close(r));writeFileSync('.verification/usage-dashboard-native.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));rmSync(home,{recursive:true,force:true})}
