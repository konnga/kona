// Actual Codex CLI with isolated CODEX_HOME and a local deterministic Responses endpoint.
// Verifies cold session totals and the first resumed turn; never uses cloud credentials.
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { zstdDecompressSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { Store } from '../src/service/store.ts'
import { Manager } from '../src/service/manager.ts'
import { findExecutable } from '../src/service/agents/catalog.ts'
import { CodexHistory } from '../src/service/agents/codex-history.ts'
const home = mkdtempSync(join(tmpdir(), 'kona-codex-usage-')), project = join(home, 'project'); mkdirSync(project)
const command = await findExecutable(process.env.KONA_CODEX_BINARY || 'codex'); if (!command) throw new Error('Installed Codex CLI required')
let requests = 0, failure
const server = createServer(async (req, res) => {
  try {
    const chunks=[]; for await(const chunk of req) chunks.push(chunk)
    let bytes=Buffer.concat(chunks); if(req.headers['content-encoding']==='zstd') bytes=zstdDecompressSync(bytes)
    if(!req.url.includes('responses')) { res.writeHead(404); res.end('{}'); return }
    assert.equal(req.headers.authorization, 'Bearer SYNTHETIC_LOCAL_USAGE_KEY'); requests++
    const body=JSON.parse(bytes.toString()); assert.equal(body.model,'fixture-model')
    const item={type:'message',id:'msg_'+randomUUID(),role:'assistant',status:'completed',content:[{type:'output_text',text:'USAGE_OK',annotations:[]}]}
    res.writeHead(200,{'Content-Type':'text/event-stream'}); const event=v=>res.write(`event: ${v.type}\ndata: ${JSON.stringify(v)}\n\n`)
    event({type:'response.created',response:{id:'resp_'+randomUUID(),object:'response',status:'in_progress',output:[]}})
    event({type:'response.output_item.added',output_index:0,item:{...item,content:[]}})
    event({type:'response.output_text.delta',item_id:item.id,output_index:0,content_index:0,delta:'USAGE_OK'})
    event({type:'response.output_item.done',output_index:0,item})
    event({type:'response.completed',response:{id:'resp',object:'response',status:'completed',output:[item],usage:{input_tokens:20,input_tokens_details:{cached_tokens:8},output_tokens:5,total_tokens:25}}}); res.end()
  } catch(error) { failure=error; res.end() }
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
let store=new Store(join(home,'data')), manager=new Manager(store,()=>{}), reader
const report={date:new Date().toISOString(),passed:false,evidence:'real Codex CLI, isolated profile and local Responses service; no cloud model',requests:0,checks:[]}
async function run(id) {
  await manager.send(id,'Reply USAGE_OK only. Do not use tools.')
  const deadline=Date.now()+30000
  while(Date.now()<deadline && !['idle','error'].includes(store.session(id).state)) await new Promise(resolve=>setTimeout(resolve,30))
  if(failure) throw failure
  const detail=manager.detail(id); assert.equal(detail.session.state,'idle',detail.items.filter(item=>item.kind==='notice').map(item=>item.text).join(';')); const end=detail.items.find(item=>item.presentation==='turn-end')
  assert.equal(end?.turn?.tokens?.total,25); return end
}
try {
  await manager.configureAgent('codex',command); const p=await manager.addProject(project)
  const profile=await manager.addAgentProfile({id:randomUUID(),agentId:'codex',name:'usage fixture',kind:'api',endpoint:`http://127.0.0.1:${server.address().port}/v1`,model:'fixture-model',createdAt:Date.now()})
  manager.profiles.secret(profile.id,'SYNTHETIC_LOCAL_USAGE_KEY'); await manager.selectAgentProfile('codex',profile.id)
  const session=await manager.createSession({projectId:p.id,agentId:'codex',historyMode:'native'})
  await run(session.id); await run(session.id)
  const nativeId=store.session(session.id).nativeId
  assert.equal((await manager.sessionMetrics(session.id,true)).usage.tokens.total,50)
  await manager.close(); store=new Store(join(home,'data')); store.setSetting(`session.${session.id}.usage`,'null'); manager=new Manager(store,()=>{}); manager.profiles.secret(profile.id,'SYNTHETIC_LOCAL_USAGE_KEY'); await manager.refreshAgents()
  const beforeRequests=requests, cold=await manager.sessionMetrics(session.id,true)
  assert.equal(requests,beforeRequests,'cold read must not send a model prompt')
  assert.equal(cold.usage.tokens.total,50); assert.equal(cold.usage.tokens.input,40); assert.equal(cold.usage.tokens.cacheRead,16)
  assert.equal(cold.usage.context.used,25); assert.equal(cold.usageError,null)
  reader=new CodexHistory(command,project,await manager.profiles.environment(profile.id)); await reader.thread(nativeId)
  const raw=await reader.process.request('thread/read',{threadId:nativeId,includeTurns:false}), before=readFileSync(raw.thread.path)
  assert.equal((await reader.metrics(nativeId)).usage.tokens.total,50)
  assert.deepEqual(readFileSync(raw.thread.path),before,'rollout must stay unchanged')
  await reader.close(); reader=undefined
  const resumed=await run(session.id)
  assert.equal(resumed.turn.tokens.total,25,'first resumed round excludes earlier 50 tokens')
  assert.equal((await manager.sessionMetrics(session.id,true)).usage.tokens.total,75)
  assert.equal(requests,3); assert.equal(store.items(session.id).filter(item=>item.kind==='assistant').length,1)
  report.passed=true; report.checks=['cold read recovers total/input/output/cache without prompting','native id, cwd and profile verified','rollout unchanged by reads','first resumed turn has a real previous total','cumulative 75 versus per-turn 25']
} finally { await reader?.close(); await manager.close(); server.closeAllConnections(); await new Promise(resolve=>server.close(resolve)); report.requests=requests; mkdirSync('.verification',{recursive:true}); writeFileSync('.verification/codex-session-usage-native.json',JSON.stringify(report,null,2)); rmSync(home,{recursive:true,force:true}) }
console.log('PASS: native Codex cold session usage and first resumed turn baseline')
