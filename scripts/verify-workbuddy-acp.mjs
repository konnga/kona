// Real published CLI with synthetic credentials and local model fixture. No real WorkBuddy login/model.
import { createServer } from 'node:http'
import { mkdtemp, mkdir, rm, realpath, readFile, writeFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { WorkbuddyDriver, prepareWorkbuddyRuntime, workbuddyEnvironment } from '../src/service/agents/workbuddy.ts'
import { WorkbuddyHistory } from '../src/service/agents/workbuddy-history.ts'
const command = await realpath(process.env.KONA_WORKBUDDY_BINARY || '.verification/runtimes/node_modules/.bin/codebuddy')
const home = await realpath(await mkdtemp(join(tmpdir(), 'kona-wb-acp-'))), cwd = join(home, 'project'); await mkdir(cwd)
let driver, failure, mode = 'reply', allow = false, requests = 0, approvals = 0, nativeId = '', reply = '', seenHeaders = [], toolNames = [], nativeIds = []
const marker = 'KONA_WORKBUDDY_LOCAL_FIXTURE', proof = join(cwd, 'proof.txt')
const server = createServer(async (req, res) => {
 try {
  const chunks=[];for await(const chunk of req)chunks.push(chunk)
  const text=Buffer.concat(chunks).toString();let body;try{body=JSON.parse(text)}catch{res.writeHead(404);res.end('{}');return}
  if (!req.url?.includes('/chat/completions')) { res.writeHead(404);res.end('{}');return }
  requests++; assert.equal(req.headers['x-ide-type'],'WorkBuddy');seenHeaders.push({host:req.headers['x-domain'],authorizationPresent:Boolean(req.headers.authorization),edition:req.headers['x-ide-name']})
  toolNames=(body.tools??[]).map(t=>t.function?.name??t.name)
  const toolResult=body.messages?.some(m=>m.role==='tool')
  let action=['write','stop'].includes(mode)&&!toolResult
  const name=toolNames.find(n=>n==='Write')??toolNames.find(n=>/write/i.test(n));if(action&&!name)action=false
  if(mode==='hold'){return}
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  const emit=(delta,finish=null)=>res.write('data: '+JSON.stringify({id:'wb-local',object:'chat.completion.chunk',created:Math.floor(Date.now()/1000),model:body.model,choices:[{index:0,delta,finish_reason:finish}]})+'\n\n')
  if(action)emit({role:'assistant',tool_calls:[{index:0,id:'call_write_'+requests,type:'function',function:{name,arguments:JSON.stringify({file_path:proof,content:marker})}}]},'tool_calls')
  else emit({role:'assistant',content: mode==='resume' ? JSON.stringify(body.messages).includes(marker)?'NATIVE_CONTEXT_OK':'MISSING_CONTEXT' : marker},'stop')
  res.write('data: [DONE]\n\n');res.end()
 }catch(error){failure=error;res.writeHead(500);res.end('{}')}
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const report={date:new Date().toISOString(),environment:'real published CodeBuddy CLI 2.176.0, synthetic API key and WorkBuddy headers, local model fixture; account token path requires real login, no real WorkBuddy account/cloud model',editions:[],passed:false}
let timer
try {
 for(const id of ['workbuddy','workbuddy-ai']){
  const nativeHome=join(home,id),config=await prepareWorkbuddyRuntime(join(home,'kona'),id,nativeHome)
  const env={...workbuddyEnvironment(id,config,{access:[Buffer.from(JSON.stringify({alg:'none',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({uid:'test-user',sub:'test-user',domain:id==='workbuddy'?'copilot.tencent.com':'www.workbuddy.ai',exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'synthetic'].join('.'),expiresAt:Date.now()+3600000,uid:'test-user',domain:id==='workbuddy'?'copilot.tencent.com':'www.workbuddy.ai',enterpriseId:''}),CODEBUDDY_BASE_URL:`http://127.0.0.1:${server.address().port}`,CODEBUDDY_API_KEY:'fixture-key-local-only',DISABLE_TELEMETRY:'1'}
  const entry={id,reply:false,history:false,resume:false,allow:false,deny:false,stop:false,modelCatalog:false}
  report.editions.push(entry);nativeId=''
  async function start(resume=null){
   driver=new WorkbuddyDriver({command,cwd,nativeId:resume,model:'',env},event=>{
    if(event.type==='native')nativeId=event.id
    if(event.type==='item'&&event.item.kind==='assistant')reply=event.item.text
    if(event.type==='item'&&event.item.state==='pending'){
     approvals++
     if(mode==='stop')queueMicrotask(()=>driver.stop())
     else driver.answer({sessionId:'test',requestId:event.item.requestId,allowed:allow})
    }
   });timer=setTimeout(()=>driver.dispose(),45000);await driver.ready()
  }
  async function close(){clearTimeout(timer);driver?.dispose();if(driver)await driver.process.closed;driver=undefined}
  async function prompt(text){reply='';try{await driver.prompt(text)}catch(error){if(!['write','stop'].includes(mode)||allow&&mode==='write')throw error};if(failure)throw failure}
  mode='reply';await start();const models=await driver.models();assert(models.length);entry.modelCatalog=true
  await prompt('Remember '+marker+'. Reply only that value. Do not use tools.');assert.equal(reply,marker);entry.reply=true
  await close();nativeIds.push(nativeId)
  const reader=new WorkbuddyHistory(id,cwd,nativeHome)
  const listed=await reader.list();assert(listed.threads.some(t=>t.id===nativeId),'Native list contains new CLI session')
  const history=await reader.read(nativeId);assert(history.items.some(i=>i.kind==='assistant'&&i.text===marker));entry.history=true
  const prior=nativeId;mode='resume';await start(prior);await prompt('What marker did I ask you to remember?');assert.equal(nativeId,prior);assert.equal(reply,'NATIVE_CONTEXT_OK');entry.resume=true;await close()
  const approvalsBefore=approvals;mode='write';allow=false;await start();await prompt('Use Write to create the requested test proof.');await close();assert.equal(await readFile(proof,'utf8').catch(()=>null),null);entry.deny=true
  mode='write';allow=true;await start();await prompt('Use Write to create the requested test proof.');await close();assert.equal(await readFile(proof,'utf8'),marker);entry.allow=true;await rm(proof)
  mode='stop';await start();await prompt('Request Write and wait for approval.');await close();assert.equal(await readFile(proof,'utf8').catch(()=>null),null);entry.stop=true;assert.equal(approvals-approvalsBefore,3)
  await reader.close()
 }
 report.passed=true;console.log('PASS: both WorkBuddy adapters with real CLI/local model, native history/resume, actual write approval/denial/stop.')
}catch(error){report.error=error instanceof Error?error.message:String(error);console.log(JSON.stringify({error:report.error,requests,approvals,toolNames,driverStderr:driver?.process.stderr?.slice(-3000)}));process.exitCode=1}
finally{
 clearTimeout(timer);driver?.dispose();if(driver)await driver.process.closed
 server.closeAllConnections();await new Promise(resolve=>server.close(resolve))
 await writeFile('.verification/workbuddy-acp-runtime.json',JSON.stringify({...report,requests,approvals,seenHeaders},null,2))
 if(report.passed)await rm(home,{recursive:true,force:true});else console.log('Retained synthetic verification directory: '+home)
}
