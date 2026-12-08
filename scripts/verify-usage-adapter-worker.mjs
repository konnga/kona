import { mkdtempSync,mkdirSync,writeFileSync,rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { JsonProcess } from '../src/service/agents/json-process.ts'
const home=mkdtempSync(join(tmpdir(),'kona-built-usage-')),gemini=join(home,'gemini'),chats=join(gemini,'tmp/project/chats');mkdirSync(chats,{recursive:true})
const date=new Date().toISOString();writeFileSync(join(chats,'session-test.json'),JSON.stringify({sessionId:'native',projectHash:'project',startTime:date,lastUpdated:date,messages:[{id:'one',type:'gemini',timestamp:date,model:'gemini-3-pro',content:'PRIVATE_MUST_NOT_LEAVE_WORKER',tokens:{input:100,output:20,cached:40,thoughts:5,tool:0,total:165}}]}))
const worker=new JsonProcess(process.execPath,[join(process.cwd(),'out/main/usage-adapter-worker.js')],home,{GEMINI_HOME:gemini});worker.on('fault',()=>worker.kill())
const report={date,evidence:'production-built isolated worker, synthetic native-format log',passed:false}
try{const result=await worker.request('collect',{source:'gemini',since:'2020-01-01T00:00:00.000Z',dataDir:home},'rpc',15000);assert.equal(result.source,'gemini');assert.equal(result.buckets.length,1);const b=result.buckets[0];assert.equal(b.input+b.output+b.cacheRead+b.cacheWrite+b.reasoning,165);assert(!JSON.stringify(result).includes('PRIVATE_MUST_NOT_LEAVE_WORKER'));const invalid=await worker.request('collect',{source:'unknown',since:'2020-01-01T00:00:00.000Z',dataDir:home});assert(invalid.failed);report.passed=true}finally{worker.kill();await worker.closed;rmSync(home,{recursive:true,force:true});writeFileSync('.verification/usage-adapter-worker.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2))}
