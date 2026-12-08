import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { AgentInstaller } from '../src/service/agent-installer.ts'
const home=mkdtempSync(join(tmpdir(),'kona-installer-live-')), report={date:new Date().toISOString(),evidence:'actual official npm registry, packages, isolated local install and executable --version',passed:false,results:[],home}
const commands={}; const installer=new AgentInstaller(home,async(id,command)=>{commands[id]=command},()=>{})
try{
 for(const id of ['codex','pi','claude','workbuddy']){
  const plan=await installer.prepare(id); installer.start(id,plan.id)
  while(installer.activeCount()) await new Promise(r=>setTimeout(r,250))
  const status=installer.status(id);report.results.push({id,version:plan.version,...status,command:commands[id]});assert.equal(status.state,'completed',status.detail)
 }
 report.passed=true
}finally{await installer.close();mkdirSync('.verification',{recursive:true});writeFileSync('.verification/agent-install-live.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2))}
